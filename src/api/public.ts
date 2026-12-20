import type { Env } from '../types';
import { apiError, clientIp, json, readJson } from '../utils/http';
import { RateLimiter } from '../utils/rateLimit';
import { randomRoomCode } from '../utils/crypto';
import { AVATARS, normalizeNickname, normalizeRoomCode, validateAvatar, validateCustomCode, validateNickname } from '../utils/validate';
import { loadSettings } from '../database/settings';
import { upsertGuest } from '../database/players';
import { countActiveRooms, createRoomRows, getRoom, releaseClosedCode, setRoomStatus } from '../database/rooms';
import { getLeaderboard } from '../database/leaderboard';
import { publicSettings } from '../game/settings';
import { isGameId, MIN_PLAYERS, MAX_PLAYERS } from '../game/games';

// Best-effort, per-isolate limiters. Add a Cloudflare WAF rate-limiting rule for stronger protection (see docs).
const roomLimiter = new RateLimiter(10, 60_000);
const feedbackLimiter = new RateLimiter(5, 10 * 60_000);

const FEEDBACK_TYPES = ['improvement', 'bug', 'feature', 'general'] as const;

function stub(env: Env, code: string) {
  return env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
}

async function doCall(env: Env, code: string, path: string, body?: unknown, method = 'POST'): Promise<{ status: number; data: any }> {
  const res = await stub(env, code).fetch(`https://room${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

export async function handlePublic(req: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  const method = req.method;

  if (path === '/api/config' && method === 'GET') {
    const s = await loadSettings(env.DB);
    return json({ ok: true, settings: publicSettings(s), avatars: AVATARS });
  }

  if (path === '/api/rooms' && method === 'POST') return createRoom(req, env);
  if (path === '/api/rooms/join' && method === 'POST') return joinRoom(req, env);

  const roomInfo = path.match(/^\/api\/rooms\/([A-Za-z0-9]{4,10})$/);
  if (roomInfo && method === 'GET') {
    const code = normalizeRoomCode(roomInfo[1]);
    const room = code ? await getRoom(env.DB, code) : null;
    if (!room || room.status === 'closed') return json({ ok: true, exists: false });
    return json({ ok: true, exists: true, game: room.game });
  }

  if (path === '/api/leaderboard' && method === 'GET') {
    const s = await loadSettings(env.DB);
    if (!s.leaderboardEnabled) return json({ ok: true, enabled: false, rows: [] });
    const g = url.searchParams.get('game') ?? 'wordduel';
    if (!isGameId(g)) return apiError(400, 'invalid_game', 'Unknown game.');
    return json({ ok: true, enabled: true, game: g, rows: await getLeaderboard(env.DB, 50, g) });
  }

  if (path === '/api/music' && method === 'GET') {
    const s = await loadSettings(env.DB);
    if (!s.musicEnabled) return json({ ok: true, enabled: false, tracks: [] });
    const { results } = await env.DB
      .prepare(
        `SELECT t.id, t.title, c.name AS category, t.url FROM music_tracks t JOIN music_categories c ON c.id = t.category_id
          WHERE t.enabled = 1 ORDER BY c.sort_order, t.sort_order, t.title`,
      )
      .all();
    return json({ ok: true, enabled: true, tracks: results ?? [] });
  }

  if (path === '/api/feedback' && method === 'POST') {
    if (!feedbackLimiter.allow(clientIp(req))) return apiError(429, 'rate_limited', 'Too many submissions. Please try again later.');
    const b = await readJson<{ type?: unknown; message?: unknown; nickname?: unknown }>(req);
    if (!b) return apiError(400, 'bad_request', 'Invalid request.');
    if (typeof b.type !== 'string' || !(FEEDBACK_TYPES as readonly string[]).includes(b.type)) return apiError(400, 'invalid_type', 'Choose a feedback type.');
    const message = typeof b.message === 'string' ? b.message.replace(/\r\n/g, '\n').trim() : '';
    if (message.length < 3 || message.length > 2000) return apiError(400, 'invalid_message', 'Please write between 3 and 2000 characters.');
    const nick = normalizeNickname(b.nickname).slice(0, 32) || null;
    await env.DB.prepare('INSERT INTO feedback (type, message, nickname, created_at) VALUES (?1, ?2, ?3, ?4)').bind(b.type, message, nick, Date.now()).run();
    return json({ ok: true });
  }

  return null;
}

async function readIdentity(req: Request, env: Env) {
  const b = await readJson<{ nickname?: unknown; avatar?: unknown; token?: unknown; code?: unknown }>(req);
  if (!b) return { error: apiError(400, 'bad_request', 'Invalid request.') } as const;
  const settings = await loadSettings(env.DB);
  const nick = validateNickname(b.nickname, settings);
  if (!nick.ok) return { error: apiError(400, 'invalid_nickname', nick.message) } as const;
  const avatar = validateAvatar(b.avatar);
  if (!avatar) return { error: apiError(400, 'invalid_avatar', 'Pick an avatar.') } as const;
  return { b, settings, nickname: nick.value, avatar } as const;
}

async function createRoom(req: Request, env: Env): Promise<Response> {
  if (!roomLimiter.allow(clientIp(req))) return apiError(429, 'rate_limited', 'Too many rooms created. Please wait a minute.');
  const id = await readIdentity(req, env);
  if (id.error) return id.error;
  const { b, settings, nickname, avatar } = id;
  if (settings.maintenanceMode) return apiError(503, 'maintenance', 'Games are in maintenance mode. Please try again soon.');
  if ((await countActiveRooms(env.DB)) >= settings.maxActiveRooms) return apiError(503, 'rooms_full', 'The server is busy right now. Please try again in a few minutes.');
  const gameRaw = (b as { game?: unknown }).game ?? 'wordduel';
  if (!isGameId(gameRaw)) return apiError(400, 'invalid_game', 'Pick one of the games.');
  const game = gameRaw;
  // how many players the room is for: 2 (default), 3 or 4. The match starts when the room is full and everybody is ready.
  const pRaw = (b as { maxPlayers?: unknown }).maxPlayers ?? 2;
  if (typeof pRaw !== 'number' || !Number.isInteger(pRaw) || pRaw < MIN_PLAYERS || pRaw > MAX_PLAYERS) return apiError(400, 'invalid_players', `Choose ${MIN_PLAYERS}, 3 or ${MAX_PLAYERS} players.`);
  const maxPlayers = pRaw;
  const custom = validateCustomCode((b as { customCode?: unknown }).customCode);
  if (!custom.ok) return apiError(400, 'invalid_code', custom.message);
  const now = Date.now();
  const guest = await upsertGuest(env.DB, { token: b.token, nickname, avatar, now });
  const matchId = crypto.randomUUID();
  let code = '';
  if (custom.value) {
    await releaseClosedCode(env.DB, custom.value, now);
    if (!(await createRoomRows(env.DB, { code: custom.value, matchId, creatorId: guest.id, nickname, now, game })))
      return apiError(409, 'code_taken', 'That room code is already in use. Please choose another one.');
    code = custom.value;
  }
  for (let i = 0; i < 5 && !code; i++) {
    const candidate = randomRoomCode();
    if (await createRoomRows(env.DB, { code: candidate, matchId, creatorId: guest.id, nickname, now, game })) { code = candidate; break; }
  }
  if (!code) return apiError(500, 'code_generation_failed', 'Could not create a room. Try again.');
  const res = await doCall(env, code, '/init', { code, matchId, player: { id: guest.id, nickname, avatar }, settings, game, maxPlayers });
  if (res.status !== 200) {
    await setRoomStatus(env.DB, code, 'closed', now);
    return apiError(500, 'room_init_failed', 'Could not start the room. Try again.');
  }
  const origin = new URL(req.url).origin;
  return json({ ok: true, code, guestId: guest.id, token: guest.token ?? null, inviteUrl: `${origin}/?room=${code}` });
}

async function joinRoom(req: Request, env: Env): Promise<Response> {
  if (!roomLimiter.allow(clientIp(req))) return apiError(429, 'rate_limited', 'Too many attempts. Please wait a minute.');
  const id = await readIdentity(req, env);
  if (id.error) return id.error;
  const { b, settings, nickname, avatar } = id;
  const code = normalizeRoomCode(b.code);
  if (!code) return apiError(400, 'invalid_code', 'Room codes have 4-10 letters or numbers.');
  const room = await getRoom(env.DB, code);
  if (!room || room.status === 'closed') return apiError(404, 'room_not_found', 'No open room has that code.');
  const now = Date.now();
  const guest = await upsertGuest(env.DB, { token: b.token, nickname, avatar, now });
  const res = await doCall(env, code, '/join', { player: { id: guest.id, nickname, avatar }, allowNew: !settings.maintenanceMode });
  if (!res.data.ok) {
    const status = res.status === 404 ? 404 : res.status === 409 ? 409 : 400;
    return apiError(status, res.data.code ?? 'join_failed', res.data.message ?? 'Could not join this room.');
  }
  return json({ ok: true, code, seat: res.data.seat, rejoined: !!res.data.rejoined, guestId: guest.id, token: guest.token ?? null });
}

/** WebSocket entry point: validates that the room exists, then hands the socket to the room's Durable Object.
 *  Authentication happens inside the Durable Object with the first {t:'auth'} message (keeps tokens out of URLs). */
export async function handleWebSocket(req: Request, env: Env, code: string): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket upgrade', { status: 426 });
  const room = await getRoom(env.DB, code);
  if (!room || room.status === 'closed') return new Response('Room not found', { status: 404 });
  return stub(env, code).fetch(new Request('https://room/ws', { headers: req.headers }));
}

export { doCall, stub };
