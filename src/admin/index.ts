import type { Env } from '../types';
import { apiError, clientIp, json, readJson } from '../utils/http';
import { hashPassword, signSession, timingSafeEqual, verifyPassword, verifySession } from '../utils/crypto';
import { loadSettings, saveSettings } from '../database/settings';
import { validateSettingsPatch } from '../game/settings';
import { listActiveRooms, setRoomStatus } from '../database/rooms';
import { doCall } from '../api/public';
import { MEDIA_ID, mediaKey, mediaUrl } from '../api/media';
import { normalizeRoomCode, parseYouTubeId, youTubeUrl } from '../utils/validate';

const COOKIE = 'wd_admin';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_FAILS = 5;
const MIN_ADMIN_PASSWORD = 8;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const FAIL_WINDOW_MS = 15 * 60 * 1000;

interface AdminSession { uid: number; u: string; exp: number }

function cookieValue(req: Request, name: string): string | null {
  const raw = req.headers.get('Cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

function sessionCookie(value: string, url: URL, maxAge: number): string {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${maxAge}${secure}`;
}

async function log(env: Env, s: AdminSession | { uid: number | null; u: string }, action: string, details: unknown = null) {
  await env.DB
    .prepare('INSERT INTO admin_activity_logs (admin_id, admin_username, action, details, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(s.uid, s.u, action, details === null ? null : JSON.stringify(details), Date.now())
    .run();
}

async function authenticate(req: Request, env: Env): Promise<AdminSession | null> {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return null;
  const token = cookieValue(req, COOKIE);
  return token ? verifySession<AdminSession>(token, env.SESSION_SECRET) : null;
}

const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
const page = (url: URL) => Math.max(0, Math.min(10_000, Number(url.searchParams.get('page') ?? 0) | 0));
const PAGE_SIZE = 25;

export async function handleAdmin(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/^\/api\/admin/, '') || '/';
  const method = req.method;

  if (path === '/status' && method === 'GET') {
    const problems: string[] = [];
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) problems.push('SESSION_SECRET is missing or shorter than 32 characters.');
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < MIN_ADMIN_PASSWORD) problems.push(`ADMIN_PASSWORD is missing or shorter than ${MIN_ADMIN_PASSWORD} characters.`);
    let database = true;
    let locked = false;
    try {
      await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_users').first();
      const f = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_login_attempts WHERE ip = ?1 AND success = 0 AND created_at > ?2').bind(clientIp(req), Date.now() - FAIL_WINDOW_MS).first<{ n: number }>();
      locked = (f?.n ?? 0) >= MAX_FAILS;
    } catch {
      database = false;
      problems.push('The database tables are missing. Run: npx wrangler d1 migrations apply wordduel-db --local (or --remote for the live site).');
    }
    if (locked) problems.push('Too many failed sign-ins from your network. Wait 15 minutes, or clear the lock (see docs/DEPLOYMENT.md, "Admin cannot sign in").');
    return json({ ok: true, configured: problems.length === 0, database, locked, problems });
  }

  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)
    return apiError(503, 'admin_not_configured', 'Admin is disabled: set the SESSION_SECRET secret (32+ characters).');

  if (path === '/login' && method === 'POST') return login(req, env, url);

  // CSRF defence in depth: SameSite=Strict cookie + required custom header on every other admin call.
  if (method !== 'GET' && req.headers.get('X-WordDuel-Admin') !== '1') return apiError(403, 'csrf', 'Missing admin header.');
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) return apiError(403, 'csrf', 'Bad origin.');

  const session = await authenticate(req, env);
  if (!session) return apiError(401, 'unauthorized', 'Please sign in.');

  if (path === '/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', url, 0) });
  }
  if (path === '/me' && method === 'GET') return json({ ok: true, username: session.u });

  if (path === '/overview' && method === 'GET') {
    const q = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())?.n ?? 0;
    const recent = await env.DB.prepare('SELECT id, admin_username, action, details, created_at FROM admin_activity_logs ORDER BY id DESC LIMIT 8').all();
    const recentMatches = await env.DB
      .prepare("SELECT id, room_code, player1_nickname, player2_nickname, status, created_at FROM game_matches ORDER BY created_at DESC LIMIT 8")
      .all();
    return json({
      ok: true,
      totalMatches: await q('SELECT COUNT(*) AS n FROM game_matches'),
      completedMatches: await q("SELECT COUNT(*) AS n FROM game_matches WHERE status = 'completed'"),
      activeRooms: await q("SELECT COUNT(*) AS n FROM rooms WHERE status IN ('waiting','playing')"),
      totalPlayers: await q('SELECT COUNT(*) AS n FROM players'),
      feedbackTotal: await q('SELECT COUNT(*) AS n FROM feedback'),
      feedbackNew: await q("SELECT COUNT(*) AS n FROM feedback WHERE status = 'new'"),
      recentActivity: recent.results,
      recentMatches: recentMatches.results,
    });
  }

  if (path === '/matches' && method === 'GET') {
    const status = url.searchParams.get('status') ?? '';
    const search = (url.searchParams.get('q') ?? '').trim().slice(0, 50);
    const where: string[] = [];
    const binds: unknown[] = [];
    if (['waiting', 'playing', 'completed', 'abandoned'].includes(status)) { where.push('m.status = ?'); binds.push(status); }
    if (search) {
      where.push("(m.room_code LIKE ? ESCAPE '\\' OR m.player1_nickname LIKE ? ESCAPE '\\' OR m.player2_nickname LIKE ? ESCAPE '\\')");
      binds.push(like(search), like(search), like(search));
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM game_matches m ${w}`).bind(...binds).first<{ n: number }>())?.n ?? 0;
    const { results } = await env.DB
      .prepare(
        `SELECT m.id, m.room_code, m.player1_nickname, m.player2_nickname, m.status, m.created_at, m.started_at, m.duration_seconds,
                w.nickname AS winner, l.nickname AS loser,
                (SELECT attempts FROM match_statistics WHERE match_id = m.id AND seat = 0) AS p1_attempts,
                (SELECT attempts FROM match_statistics WHERE match_id = m.id AND seat = 1) AS p2_attempts,
                (SELECT COUNT(*) FROM hint_requests WHERE match_id = m.id AND status = 'completed') AS hints_used
           FROM game_matches m LEFT JOIN players w ON w.id = m.winner_id LEFT JOIN players l ON l.id = m.loser_id
           ${w} ORDER BY m.created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${page(url) * PAGE_SIZE}`,
      )
      .bind(...binds)
      .all();
    return json({ ok: true, total, pageSize: PAGE_SIZE, rows: results });
  }

  const matchDetail = path.match(/^\/matches\/([0-9a-fA-F-]{36})$/);
  if (matchDetail && method === 'GET') {
    const id = matchDetail[1];
    const match = await env.DB.prepare('SELECT * FROM game_matches WHERE id = ?1').bind(id).first();
    if (!match) return apiError(404, 'not_found', 'Match not found.');
    const stats = await env.DB.prepare('SELECT s.*, p.nickname FROM match_statistics s JOIN players p ON p.id = s.player_id WHERE s.match_id = ?1 ORDER BY seat').bind(id).all();
    const hints = await env.DB
      .prepare(
        `SELECT h.*, a.nickname AS requester, b.nickname AS responder FROM hint_requests h
           JOIN players a ON a.id = h.requester_id JOIN players b ON b.id = h.responder_id WHERE h.match_id = ?1 ORDER BY h.requested_at`,
      )
      .bind(id)
      .all();
    const guesses = await env.DB
      .prepare('SELECT g.letter, g.is_correct, g.turn_number, g.created_at, p.nickname FROM letter_guesses g JOIN players p ON p.id = g.player_id WHERE g.match_id = ?1 ORDER BY g.turn_number')
      .bind(id)
      .all();
    const chat = await env.DB.prepare('SELECT nickname, message, created_at FROM chat_messages WHERE match_id = ?1 ORDER BY id').bind(id).all();
    return json({ ok: true, match, stats: stats.results, hints: hints.results, guesses: guesses.results, chat: chat.results });
  }

  if (path === '/hints' && method === 'GET') {
    const { results } = await env.DB
      .prepare(
        `SELECT h.id, h.match_id, m.room_code, h.hint_type, h.payload, h.status, h.requested_at, h.responded_at,
                a.nickname AS requester, b.nickname AS responder
           FROM hint_requests h JOIN players a ON a.id = h.requester_id JOIN players b ON b.id = h.responder_id
           JOIN game_matches m ON m.id = h.match_id ORDER BY h.requested_at DESC LIMIT ${PAGE_SIZE} OFFSET ${page(url) * PAGE_SIZE}`,
      )
      .all();
    return json({ ok: true, pageSize: PAGE_SIZE, rows: results });
  }

  if (path === '/players' && method === 'GET') {
    const search = (url.searchParams.get('q') ?? '').trim().slice(0, 50);
    const w = search ? "WHERE p.nickname LIKE ?1 ESCAPE '\\'" : '';
    const stmt = env.DB.prepare(
      `SELECT p.id AS guest_ref, p.nickname, p.avatar, p.last_seen, p.created_at,
              COUNT(m.id) AS played, COALESCE(SUM(s.won), 0) AS wins, COUNT(m.id) - COALESCE(SUM(s.won), 0) AS losses,
              MIN(CASE WHEN s.won = 1 THEN s.attempts END) AS best_attempts
         FROM players p
         LEFT JOIN match_statistics s ON s.player_id = p.id
         LEFT JOIN game_matches m ON m.id = s.match_id AND m.status = 'completed'
         ${w} GROUP BY p.id ORDER BY p.last_seen DESC LIMIT ${PAGE_SIZE} OFFSET ${page(url) * PAGE_SIZE}`,
    );
    const { results } = await (search ? stmt.bind(like(search)) : stmt).all();
    return json({ ok: true, pageSize: PAGE_SIZE, rows: results });
  }

  if (path === '/feedback' && method === 'GET') {
    const status = url.searchParams.get('status') ?? '';
    const type = url.searchParams.get('type') ?? '';
    const search = (url.searchParams.get('q') ?? '').trim().slice(0, 50);
    const where: string[] = [];
    const binds: unknown[] = [];
    if (['new', 'reviewed', 'resolved'].includes(status)) { where.push('status = ?'); binds.push(status); }
    if (['improvement', 'bug', 'feature', 'general'].includes(type)) { where.push('type = ?'); binds.push(type); }
    if (search) { where.push("(message LIKE ? ESCAPE '\\' OR nickname LIKE ? ESCAPE '\\')"); binds.push(like(search), like(search)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { results } = await env.DB
      .prepare(`SELECT * FROM feedback ${w} ORDER BY created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${page(url) * PAGE_SIZE}`)
      .bind(...binds)
      .all();
    return json({ ok: true, pageSize: PAGE_SIZE, rows: results });
  }

  const fb = path.match(/^\/feedback\/(\d+)$/);
  if (fb) {
    const id = Number(fb[1]);
    if (method === 'PATCH') {
      const b = await readJson<{ status?: unknown }>(req);
      if (!b || (b.status !== 'reviewed' && b.status !== 'resolved' && b.status !== 'new')) return apiError(400, 'bad_request', 'Invalid status.');
      const r = await env.DB.prepare('UPDATE feedback SET status = ?1 WHERE id = ?2').bind(b.status, id).run();
      if (!r.meta.changes) return apiError(404, 'not_found', 'Feedback not found.');
      await log(env, session, 'feedback.status', { id, status: b.status });
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const r = await env.DB.prepare('DELETE FROM feedback WHERE id = ?1').bind(id).run();
      if (!r.meta.changes) return apiError(404, 'not_found', 'Feedback not found.');
      await log(env, session, 'feedback.delete', { id });
      return json({ ok: true });
    }
  }

  if (path === '/settings') {
    if (method === 'GET') return json({ ok: true, settings: await loadSettings(env.DB) });
    if (method === 'PUT') {
      const b = await readJson<Record<string, unknown>>(req);
      if (!b) return apiError(400, 'bad_request', 'Invalid request.');
      const current = await loadSettings(env.DB);
      const res = validateSettingsPatch(b, current);
      if (!res.ok) return apiError(400, 'invalid_settings', res.errors.join('; '), { errors: res.errors });
      await saveSettings(env.DB, res.changes, Date.now());
      await log(env, session, 'settings.update', res.changes);
      return json({ ok: true, settings: res.merged, note: 'Applies to new rooms. Rooms already in progress keep the rules they started with.' });
    }
  }

  if (path === '/music' && method === 'GET') {
    const tracks = await env.DB.prepare('SELECT t.*, c.name AS category FROM music_tracks t JOIN music_categories c ON c.id = t.category_id ORDER BY c.sort_order, t.sort_order, t.title').all();
    const categories = await env.DB.prepare('SELECT * FROM music_categories ORDER BY sort_order, name').all();
    return json({ ok: true, tracks: tracks.results, categories: categories.results });
  }
  if (path === '/music/upload' && method === 'POST') {
    // Upload an MP3 you own or are licensed to use. It is stored in R2 and streamed from there, no redeploy needed.
    if (!env.MUSIC) return apiError(503, 'r2_not_configured', 'File storage is not set up. Create the R2 bucket and binding first (see docs/DEPLOYMENT.md, "Uploading MP3 files").');
    const declared = Number(req.headers.get('Content-Length') ?? 0);
    if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return apiError(413, 'too_large', `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB). Re-export it at a lower bitrate, e.g. 64 kbps.`);
    let form: FormData;
    try { form = await req.formData(); } catch { return apiError(400, 'bad_request', 'Upload could not be read.'); }
    const file = form.get('file');
    if (!(file instanceof File)) return apiError(400, 'no_file', 'Choose an MP3 file.');
    if (file.size === 0) return apiError(400, 'empty_file', 'The file is empty.');
    if (file.size > MAX_UPLOAD_BYTES) return apiError(413, 'too_large', `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB). Re-export it at a lower bitrate, e.g. 64 kbps.`);
    if (form.get('rights') !== 'yes') return apiError(400, 'rights_required', 'Confirm that you own this file or are licensed to use it.');
    const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    const isMp3 = (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0); // "ID3" tag or MPEG frame sync
    if (!isMp3) return apiError(400, 'not_mp3', 'This does not look like an MP3 file. Only .mp3 is accepted.');
    const categoryId = typeof form.get('categoryId') === 'string' ? (form.get('categoryId') as string) : '';
    if (!(await env.DB.prepare('SELECT id FROM music_categories WHERE id = ?1').bind(categoryId).first())) return apiError(400, 'invalid_category', 'Choose a category.');
    const rawTitle = typeof form.get('title') === 'string' ? (form.get('title') as string).trim() : '';
    const title = (rawTitle || file.name.replace(/\.mp3$/i, '').replace(/[_]+/g, ' ')).trim().slice(0, 80);
    if (!title) return apiError(400, 'invalid_title', 'Title is required (max 80 characters).');
    const note = typeof form.get('license') === 'string' ? (form.get('license') as string).trim().slice(0, 120) : '';
    const id = `trk_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
    await env.MUSIC.put(mediaKey(id), file.stream(), { httpMetadata: { contentType: 'audio/mpeg' } });
    await env.DB
      .prepare('INSERT INTO music_tracks (id, title, category_id, url, license, enabled, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, 100, ?6)')
      .bind(id, title, categoryId, mediaUrl(id), `Uploaded by admin, who confirms the rights${note ? ': ' + note : ''}`, Date.now())
      .run();
    await log(env, session, 'music.upload', { id, title, bytes: file.size });
    return json({ ok: true, id, title, bytes: file.size });
  }
  if (path === '/music/youtube/check' && method === 'POST') {
    // Asks YouTube whether each saved YouTube track may still be embedded; disables the ones that may not.
    const { results } = await env.DB.prepare("SELECT id, title, url, enabled FROM music_tracks WHERE url LIKE 'https://www.youtube.com/watch?v=%'").all<{ id: string; title: string; url: string; enabled: number }>();
    const rows = (results ?? []).slice(0, 40);
    const outcome = await Promise.all(rows.map(async (t) => {
      const id = parseYouTubeId(t.url);
      const r = id ? await youTubeTitle(id) : '';
      return { t, status: r === 'blocked' ? 'blocked' : r === '' ? 'unknown' : 'ok' } as const;
    }));
    let disabled = 0;
    for (const o of outcome) if (o.status === 'blocked' && o.t.enabled) { await env.DB.prepare('UPDATE music_tracks SET enabled = 0 WHERE id = ?1').bind(o.t.id).run(); disabled++; }
    await log(env, session, 'music.youtube.check', { checked: rows.length, disabled });
    return json({ ok: true, disabled, results: outcome.map((o) => ({ title: o.t.title, url: o.t.url, status: o.status })) });
  }
  if (path === '/music/youtube/search' && method === 'GET') {
    // Search that returns ONLY videos YouTube says can be embedded and played on other sites (avoids error 150).
    if (!env.YOUTUBE_API_KEY) return json({ ok: true, configured: false, results: [] });
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
    if (q.length < 2) return apiError(400, 'invalid_query', 'Type at least 2 characters.');
    const api = new URL('https://www.googleapis.com/youtube/v3/search');
    api.search = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', maxResults: '12', safeSearch: 'moderate', q, key: env.YOUTUBE_API_KEY }).toString();
    try {
      const r = await fetch(api, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) {
        const e = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
        return apiError(502, 'youtube_error', `YouTube search failed (${r.status}): ${e.error?.message ?? 'check YOUTUBE_API_KEY and that "YouTube Data API v3" is enabled for it'}`);
      }
      const j = (await r.json()) as { items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string; thumbnails?: { default?: { url?: string } } } }> };
      // Second, stricter check: ask YouTube for each video's real status (search's embeddable filter alone lets some through).
      const ids = (j.items ?? []).map((x) => x.id?.videoId).filter((x): x is string => !!x && /^[A-Za-z0-9_-]{11}$/.test(x));
      let playable: Set<string> | null = null;
      if (ids.length) {
        try {
          const vu = new URL('https://www.googleapis.com/youtube/v3/videos');
          vu.search = new URLSearchParams({ part: 'status,contentDetails', id: ids.join(','), key: env.YOUTUBE_API_KEY }).toString();
          const vr = await fetch(vu, { signal: AbortSignal.timeout(6000) });
          if (vr.ok) {
            const vj = (await vr.json()) as { items?: Array<{ id: string; status?: { embeddable?: boolean; privacyStatus?: string }; contentDetails?: { regionRestriction?: unknown; contentRating?: { ytRating?: string } } }> };
            playable = new Set((vj.items ?? []).filter((v) => v.status?.embeddable === true && v.status?.privacyStatus === 'public' && !v.contentDetails?.regionRestriction && v.contentDetails?.contentRating?.ytRating !== 'ytAgeRestricted').map((v) => v.id));
          }
        } catch { /* keep the unfiltered list */ }
      }
      const existing = new Set(((await env.DB.prepare("SELECT url FROM music_tracks WHERE url LIKE 'https://www.youtube.com/watch?v=%'").all<{ url: string }>()).results ?? []).map((x) => x.url));
      const results = (j.items ?? []).filter((x) => x.id?.videoId && /^[A-Za-z0-9_-]{11}$/.test(x.id.videoId) && (!playable || playable.has(x.id.videoId))).map((x) => ({
        videoId: x.id!.videoId!, title: decodeEntities(x.snippet?.title ?? '').slice(0, 80), channel: decodeEntities(x.snippet?.channelTitle ?? '').slice(0, 60),
        thumb: x.snippet?.thumbnails?.default?.url?.startsWith('https://') ? x.snippet.thumbnails.default.url : '', added: existing.has(youTubeUrl(x.id!.videoId!)),
      }));
      return json({ ok: true, configured: true, results });
    } catch { return apiError(502, 'youtube_unreachable', 'Could not reach YouTube right now.'); }
  }
  if (path === '/music/youtube' && method === 'POST') {
    // Paste one or many YouTube links (one per line). Titles are fetched from YouTube's public oEmbed endpoint.
    const b = await readJson<Record<string, unknown>>(req, 20_000);
    const categoryId = typeof b?.categoryId === 'string' ? b.categoryId : '';
    if (!(await env.DB.prepare('SELECT id FROM music_categories WHERE id = ?1').bind(categoryId).first())) return apiError(400, 'invalid_category', 'Choose a category.');
    const lines = (typeof b?.links === 'string' ? b.links : '').split(/[\r\n,]+/).map((x) => x.trim()).filter(Boolean);
    if (lines.length === 0) return apiError(400, 'no_links', 'Paste at least one YouTube link.');
    if (lines.length > 15) return apiError(400, 'too_many', 'Add at most 15 links at a time.');
    const results: { link: string; ok: boolean; title?: string; reason?: string }[] = [];
    const seen = new Set<string>();
    const jobs: { link: string; id: string }[] = [];
    for (const link of lines) {
      const id = parseYouTubeId(link);
      if (!id) results.push({ link, ok: false, reason: 'Not a YouTube video link (playlists and channels are not supported).' });
      else if (seen.has(id)) results.push({ link, ok: false, reason: 'Duplicate in this list.' });
      else { seen.add(id); jobs.push({ link, id }); }
    }
    const titles = await Promise.all(jobs.map((j) => youTubeTitle(j.id)));
    for (let i = 0; i < jobs.length; i++) {
      const { link, id } = jobs[i];
      const url = youTubeUrl(id);
      if (await env.DB.prepare('SELECT 1 FROM music_tracks WHERE url = ?1').bind(url).first()) { results.push({ link, ok: false, reason: 'Already in the library.' }); continue; }
      const t = titles[i];
      if (t === 'blocked') { results.push({ link, ok: false, reason: 'YouTube says this video cannot be embedded or does not exist.' }); continue; }
      const title = (t || `YouTube ${id}`).slice(0, 80);
      await env.DB
        .prepare('INSERT INTO music_tracks (id, title, category_id, url, license, enabled, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, 100, ?6)')
        .bind(`trk_${crypto.randomUUID().slice(0, 8)}`, title, categoryId, url, 'Played through the official YouTube embedded player', Date.now())
        .run();
      results.push({ link, ok: true, title });
    }
    const added = results.filter((r) => r.ok).length;
    await log(env, session, 'music.youtube.add', { added, total: lines.length });
    return json({ ok: true, added, results });
  }
  if (path === '/music' && method === 'POST') {
    const b = await readJson<Record<string, unknown>>(req);
    let title = typeof b?.title === 'string' ? b.title.trim() : '';
    let trackUrl = typeof b?.url === 'string' ? b.url.trim() : '';
    const categoryId = typeof b?.categoryId === 'string' ? b.categoryId : '';
    let license = typeof b?.license === 'string' ? b.license.trim().slice(0, 200) : '';
    const ytId = parseYouTubeId(trackUrl);
    if (ytId) {
      trackUrl = youTubeUrl(ytId);
      license = license || 'Played through the official YouTube embedded player';
      if (!title) title = ((await youTubeTitle(ytId)) || '').replace(/^blocked$/, '') || `YouTube ${ytId}`;
    }
    if (!title || title.length > 80) return apiError(400, 'invalid_title', 'Title is required (max 80 characters).');
    if (!/^(\/[A-Za-z0-9._\-\/]+|https:\/\/[^\s]+)$/.test(trackUrl)) return apiError(400, 'invalid_url', 'URL must be a site path like /music/x.mp3 or an https:// link.');
    if (!license) return apiError(400, 'license_required', 'State the license or permission for this track (public domain, royalty-free, own work...).');
    const cat = await env.DB.prepare('SELECT id FROM music_categories WHERE id = ?1').bind(categoryId).first();
    if (!cat) return apiError(400, 'invalid_category', 'Unknown category.');
    const id = `trk_${crypto.randomUUID().slice(0, 8)}`;
    await env.DB
      .prepare('INSERT INTO music_tracks (id, title, category_id, url, license, enabled, sort_order, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, 100, ?6)')
      .bind(id, title, categoryId, trackUrl, license, Date.now())
      .run();
    await log(env, session, 'music.add', { id, title, url: trackUrl, license });
    return json({ ok: true, id });
  }
  const mt = path.match(/^\/music\/(trk_[A-Za-z0-9_]+)$/);
  if (mt) {
    const id = mt[1];
    if (method === 'PATCH') {
      const b = await readJson<Record<string, unknown>>(req);
      if (!b) return apiError(400, 'bad_request', 'Invalid request.');
      const sets: string[] = [];
      const binds: unknown[] = [];
      if (typeof b.title === 'string') {
        const t = b.title.trim();
        if (!t || t.length > 80) return apiError(400, 'invalid_title', 'Title is required (max 80 characters).');
        sets.push('title = ?'); binds.push(t);
      }
      if (typeof b.enabled === 'boolean') { sets.push('enabled = ?'); binds.push(b.enabled ? 1 : 0); }
      if (typeof b.categoryId === 'string') {
        if (!(await env.DB.prepare('SELECT 1 FROM music_categories WHERE id = ?1').bind(b.categoryId).first())) return apiError(400, 'invalid_category', 'Unknown category.');
        sets.push('category_id = ?'); binds.push(b.categoryId);
      }
      if (!sets.length) return apiError(400, 'bad_request', 'Nothing to update.');
      const r = await env.DB.prepare(`UPDATE music_tracks SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();
      if (!r.meta.changes) return apiError(404, 'not_found', 'Track not found.');
      await log(env, session, 'music.edit', { id, ...b });
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const r = await env.DB.prepare('DELETE FROM music_tracks WHERE id = ?1').bind(id).run();
      if (!r.meta.changes) return apiError(404, 'not_found', 'Track not found.');
      if (env.MUSIC && MEDIA_ID.test(id)) { try { await env.MUSIC.delete(mediaKey(id)); } catch { /* object already gone */ } }
      await log(env, session, 'music.remove', { id });
      return json({ ok: true });
    }
  }
  if (path === '/music/categories' && method === 'POST') {
    const b = await readJson<{ name?: unknown }>(req);
    const name = typeof b?.name === 'string' ? b.name.trim() : '';
    if (!name || name.length > 30) return apiError(400, 'invalid_name', 'Category name required (max 30 characters).');
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `cat-${Date.now()}`;
    try {
      await env.DB.prepare('INSERT INTO music_categories (id, name, sort_order) VALUES (?1, ?2, 50)').bind(id, name).run();
    } catch {
      return apiError(409, 'exists', 'That category already exists.');
    }
    await log(env, session, 'music.category.add', { id, name });
    return json({ ok: true, id });
  }
  const mc = path.match(/^\/music\/categories\/([a-z0-9-]+)$/);
  if (mc) {
    const id = mc[1];
    if (method === 'PATCH') {
      const b = await readJson<{ name?: unknown }>(req);
      const name = typeof b?.name === 'string' ? b.name.trim() : '';
      if (!name || name.length > 30) return apiError(400, 'invalid_name', 'Category name required (max 30 characters).');
      try {
        const r = await env.DB.prepare('UPDATE music_categories SET name = ?1 WHERE id = ?2').bind(name, id).run();
        if (!r.meta.changes) return apiError(404, 'not_found', 'Category not found.');
      } catch {
        return apiError(409, 'exists', 'That category name already exists.');
      }
      await log(env, session, 'music.category.rename', { id, name });
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM music_tracks WHERE category_id = ?1').bind(id).first<{ n: number }>();
      if ((used?.n ?? 0) > 0) return apiError(409, 'in_use', 'Move or remove the tracks in this category first.');
      const r = await env.DB.prepare('DELETE FROM music_categories WHERE id = ?1').bind(id).run();
      if (!r.meta.changes) return apiError(404, 'not_found', 'Category not found.');
      await log(env, session, 'music.category.remove', { id });
      return json({ ok: true });
    }
  }

  if (path === '/rooms' && method === 'GET') {
    const rooms = (await listActiveRooms(env.DB)) as { code: string }[];
    return json({ ok: true, rooms });
  }
  const rm = path.match(/^\/rooms\/([A-Za-z0-9]{6})(\/close)?$/);
  if (rm) {
    const code = normalizeRoomCode(rm[1])!;
    if (!rm[2] && method === 'GET') {
      const r = await doCall(env, code, '/inspect', undefined, 'GET');
      return r.status === 200 ? json(r.data) : apiError(404, 'not_found', 'Live room state is not available (the room may have ended).');
    }
    if (rm[2] && method === 'POST') {
      const r = await doCall(env, code, '/close', { reason: `closed by admin ${session.u}` });
      if (r.status !== 200) await setRoomStatus(env.DB, code, 'closed', Date.now()); // DO already purged: just fix the index row
      await log(env, session, 'room.close', { code });
      return json({ ok: true });
    }
  }

  if (path === '/logs' && method === 'GET') {
    const { results } = await env.DB
      .prepare(`SELECT id, admin_username, action, details, created_at FROM admin_activity_logs ORDER BY id DESC LIMIT ${PAGE_SIZE} OFFSET ${page(url) * PAGE_SIZE}`)
      .all();
    return json({ ok: true, pageSize: PAGE_SIZE, rows: results });
  }

  return apiError(404, 'not_found', 'Unknown admin endpoint.');
}

function decodeEntities(t: string): string {
  return t.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

/** Title via YouTube oEmbed. Returns '' if the lookup failed (offline etc.), 'blocked' if YouTube refuses the video. */
async function youTubeTitle(id: string): Promise<string> {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(youTubeUrl(id))}`, { signal: AbortSignal.timeout(4000) });
    if (r.status === 401 || r.status === 403 || r.status === 404) return 'blocked';
    if (!r.ok) return '';
    const j = (await r.json()) as { title?: unknown };
    return typeof j.title === 'string' ? j.title.trim() : '';
  } catch { return ''; }
}

async function login(req: Request, env: Env, url: URL): Promise<Response> {
  try {
    return await loginInner(req, env, url);
  } catch (e) {
    console.error('admin login failed', e);
    return apiError(500, 'db_error', 'Sign-in could not run: the database is not ready. Run "npx wrangler d1 migrations apply wordduel-db --local" (or --remote for the live site) and try again.');
  }
}

async function loginInner(req: Request, env: Env, url: URL): Promise<Response> {
  const ip = clientIp(req);
  const now = Date.now();
  const fails = await env.DB
    .prepare('SELECT COUNT(*) AS n FROM admin_login_attempts WHERE ip = ?1 AND success = 0 AND created_at > ?2')
    .bind(ip, now - FAIL_WINDOW_MS)
    .first<{ n: number }>();
  if ((fails?.n ?? 0) >= MAX_FAILS) return apiError(429, 'locked', 'Too many failed attempts. Try again in 15 minutes.');
  const b = await readJson<{ username?: unknown; password?: unknown }>(req, 2048);
  const username = typeof b?.username === 'string' ? b.username.trim().slice(0, 64) : '';
  const password = typeof b?.password === 'string' ? b.password.slice(0, 256) : '';
  const record = async (ok: boolean) => {
    await env.DB.prepare('INSERT INTO admin_login_attempts (ip, success, created_at) VALUES (?1, ?2, ?3)').bind(ip, ok ? 1 : 0, now).run();
  };

  // The ADMIN_USERNAME / ADMIN_PASSWORD secrets are the source of truth: whenever they are entered correctly the
  // matching admin row is created, or its stored hash is refreshed (so changing the secret just works).
  let envControlled = false; // true when this username is the one managed by the secrets
  let envMatch = false;
  if (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= MIN_ADMIN_PASSWORD) {
    const envUser = (env.ADMIN_USERNAME || 'admin').trim();
    envControlled = username.toLowerCase() === envUser.toLowerCase();
    const enc = new TextEncoder();
    // `wrangler secret put` from a pipe (echo "pw" | ...) stores a trailing newline; accept the trimmed value too.
    const secrets = [...new Set([env.ADMIN_PASSWORD, env.ADMIN_PASSWORD.trim()])].filter((x) => x.length >= MIN_ADMIN_PASSWORD);
    const given = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(password)));
    let pwOk = false;
    for (const sct of secrets) pwOk = timingSafeEqual(given, new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(sct)))) || pwOk;
    const same = pwOk && envControlled;
    envMatch = same;
    if (same) {
      const existing = await env.DB.prepare('SELECT id, password_hash FROM admin_users WHERE username = ?1').bind(envUser).first<{ id: number; password_hash: string }>();
      if (!existing) {
        await env.DB.prepare('INSERT INTO admin_users (username, password_hash, created_at) VALUES (?1, ?2, ?3)').bind(envUser, await hashPassword(password), now).run();
      } else if (!(await verifyPassword(password, existing.password_hash))) {
        await env.DB.prepare('UPDATE admin_users SET password_hash = ?1 WHERE id = ?2').bind(await hashPassword(password), existing.id).run();
      }
    }
  }
  const lookupName = envControlled ? (env.ADMIN_USERNAME || 'admin').trim() : username;
  const user = lookupName
    ? await env.DB.prepare('SELECT id, username, password_hash FROM admin_users WHERE username = ?1').bind(lookupName).first<{ id: number; username: string; password_hash: string }>()
    : null;
  // Always run a hash verification so response time does not reveal whether the username exists.
  const dummy = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const dbOk = await verifyPassword(password, user?.password_hash ?? dummy);
  const ok = envControlled ? envMatch : dbOk; // a stale stored hash can never override the secret
  if (!user || !ok) {
    await record(false);
    await log(env, { uid: null, u: username || '(blank)' }, 'login.failed', { ip });
    return apiError(401, 'invalid_credentials', 'Wrong username or password.');
  }
  await record(true);
  await env.DB.prepare('UPDATE admin_users SET last_login = ?1 WHERE id = ?2').bind(now, user.id).run();
  const session: AdminSession = { uid: user.id, u: user.username, exp: now + SESSION_TTL_MS };
  await log(env, session, 'login.success', { ip });
  const token = await signSession({ ...session }, env.SESSION_SECRET!);
  return json({ ok: true, username: user.username }, 200, { 'Set-Cookie': sessionCookie(token, url, SESSION_TTL_MS / 1000) });
}
