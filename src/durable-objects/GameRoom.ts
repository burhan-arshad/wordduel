// One SQLite-backed Durable Object per game room. Holds all live state (including the secret words)
// server-side and talks to clients over hibernatable WebSockets. D1 receives the durable records.
import type { Env } from '../types';
import * as E from '../game/engine';
import type { Guest, RoomState, TrackRef } from '../game/engine';
import { findGuestIdByToken } from '../database/players';
import { insertChat, insertRematch, markMatchStarted, persistMatch, addMatchPlayer } from '../database/matches';
import { setRoomStatus } from '../database/rooms';
import { RateLimiter } from '../utils/rateLimit';
import { miniAction, miniDeadline, miniTick, miniView, isGameId, type MiniOutcome } from '../game/games';

const IDLE_TTL_MS = 2 * 60 * 60 * 1000; // close rooms idle for 2 hours
const PURGE_AFTER_MS = 10 * 60 * 1000; // delete storage 10 minutes after closing
const AUTH_TIMEOUT_MS = 10_000;
const MAX_MESSAGE_BYTES = 4096;
const TRACK_CACHE_MS = 60_000;

interface SocketAttachment {
  authed: boolean;
  seat: number;
  guestId: string | null;
  connectedAt: number;
}

type Msg = { t: string; [k: string]: unknown };

export class GameRoom {
  private state: RoomState | null = null;
  private general = new RateLimiter(40, 10_000);
  private chatLimiter = new RateLimiter(5, 10_000);
  private authLimiter = new RateLimiter(10, 60_000);
  // Tug of War taps and drawing strokes are frequent but tiny, so they get their own (larger) budget.
  private mgLimiter = new RateLimiter(90, 5_000);
  private lastSave = 0;
  private tracks: { at: number; list: TrackRef[] } | null = null;

  constructor(private ctx: DurableObjectState, private env: Env) {
    this.ctx.blockConcurrencyWhile(async () => {
      this.state = (await this.ctx.storage.get<RoomState>('room')) ?? null;
      if (this.state && !this.state.game) { this.state.game = 'wordduel'; this.state.mg = null; } // rooms saved before multi-game support
      if (this.state && !this.state.maxPlayers) this.state.maxPlayers = 2; // rooms saved before 2-4 player support
    });
  }

  // ------------------------------------------------------------------ HTTP (internal: only the Worker can reach this)

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    try {
      if (url.pathname === '/ws') return this.upgrade(request);
      if (request.method === 'POST' && url.pathname === '/init') {
        const b = (await request.json()) as { code: string; matchId: string; player: Guest; settings: RoomState['settings']; game?: string; maxPlayers?: number };
        if (this.state) return this.reply({ ok: false, code: 'exists' }, 409);
        this.state = E.createRoom({ code: b.code, matchId: b.matchId, creator: b.player, settings: b.settings, now, game: isGameId(b.game) ? b.game : 'wordduel', maxPlayers: b.maxPlayers });
        await this.save();
        return this.reply({ ok: true, seat: 0 });
      }
      if (!this.state) return this.reply({ ok: false, code: 'no_room', message: 'Room not found.' }, 404);
      if (request.method === 'POST' && url.pathname === '/join') {
        const b = (await request.json()) as { player: Guest; allowNew?: boolean };
        const res = E.joinRoom(this.state, b.player, now, { allowNew: b.allowNew });
        if (!res.ok) return this.reply(res, res.code === 'room_full' ? 409 : 400);
        if (!res.rejoined) {
          await this.d1(() => addMatchPlayer(this.env.DB, this.state!.matchId, res.seat, b.player.id, b.player.nickname, this.state!.players.length));
          await this.save();
          await this.broadcast();
        }
        return this.reply({ ok: true, seat: res.seat, rejoined: res.rejoined });
      }
      if (request.method === 'GET' && url.pathname === '/inspect') return this.reply(this.inspect());
      if (request.method === 'POST' && url.pathname === '/close') {
        const b = (await request.json().catch(() => ({}))) as { reason?: string };
        await this.close(b.reason ?? 'closed by admin');
        return this.reply({ ok: true });
      }
    } catch (e) {
      console.error('GameRoom.fetch error', e);
      return this.reply({ ok: false, code: 'server_error', message: 'Server error.' }, 500);
    }
    return this.reply({ ok: false, code: 'not_found' }, 404);
  }

  private upgrade(request: Request): Response {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket upgrade', { status: 426 });
    if (!this.state || this.state.closed) return new Response('Room not available', { status: 404 });
    const pair = new WebSocketPair();
    this.acceptSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** Accept a hibernatable socket. It must send {t:'auth'} within AUTH_TIMEOUT_MS. */
  acceptSocket(ws: WebSocket): WebSocket {
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ authed: false, seat: -1, guestId: null, connectedAt: Date.now() } satisfies SocketAttachment);
    void this.reschedule();
    return ws;
  }

  // ------------------------------------------------------------------ WebSocket handlers

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att) return ws.close(1008, 'no session');
    if (typeof data !== 'string' || data.length > MAX_MESSAGE_BYTES) return this.sendErr(ws, 'bad_message', 'Message too large or not text.');
    let msg: Msg;
    try {
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') throw new Error('shape');
      msg = parsed;
    } catch {
      return this.sendErr(ws, 'bad_message', 'Malformed message.');
    }
    if (!att.authed) {
      if (msg.t !== 'auth') return ws.close(4401, 'auth required');
      return this.handleAuth(ws, att, msg);
    }
    if (!this.state) return ws.close(4404, 'room gone');
    if (!(msg.t === 'mg' ? this.mgLimiter : this.general).allow(att.guestId!)) return this.sendErr(ws, 'rate_limited', 'Slow down a little.');
    // Re-derive the seat from the verified guest id on every message (never trust the client).
    const seat = E.seatOf(this.state, att.guestId!);
    if (seat < 0) return ws.close(4403, 'not a member');
    try {
      await this.handle(ws, seat, msg);
    } catch (e) {
      console.error('handle error', e);
      this.sendErr(ws, 'server_error', 'Something went wrong.');
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    try { ws.close(); } catch { /* already closed */ }
    if (this.state && !this.state.closed) await this.broadcast();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const s = this.state;
    if (!s) return;
    // Unauthenticated sockets
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att?.authed && now - (att?.connectedAt ?? 0) >= AUTH_TIMEOUT_MS) ws.close(4401, 'auth timeout');
    }
    if (s.closed) {
      if (s.closedAt !== null && now >= s.closedAt + PURGE_AFTER_MS) {
        await this.ctx.storage.deleteAll();
        this.state = null;
      }
      return;
    }
    const expired = E.expireHints(s, now);
    for (const r of expired) {
      this.send(r.requester, { t: 'event', kind: 'hint_expired', requestId: r.id, type: r.type });
      this.send(E.targetOf(s, r.requester), { t: 'event', kind: 'hint_expired', requestId: r.id, type: r.type, incoming: true });
    }
    if (now - s.lastActivity >= IDLE_TTL_MS) {
      await this.close('idle timeout');
      return;
    }
    const tick = miniTick(s, now);
    if (tick.changed) {
      await this.save(false);
      await this.afterMini(tick, now);
    }
    if (expired.length) {
      await this.save(false);
      await this.broadcast();
    }
    await this.reschedule();
  }

  // ------------------------------------------------------------------ auth

  private async handleAuth(ws: WebSocket, att: SocketAttachment, msg: Msg): Promise<void> {
    if (!this.state) return ws.close(4404, 'room gone');
    if (!this.authLimiter.allow('auth')) return ws.close(1008, 'too many attempts');
    const guestId = await findGuestIdByToken(this.env.DB, msg.token);
    const seat = guestId ? E.seatOf(this.state, guestId) : -1;
    if (!guestId || seat < 0) {
      this.sendRaw(ws, { t: 'auth_failed', code: 'not_a_member', message: 'You are not a player in this room.' });
      return ws.close(4403, 'not a member');
    }
    if (this.state.closed) {
      this.sendRaw(ws, { t: 'auth_failed', code: 'room_closed', message: 'This room has been closed.' });
      return ws.close(4410, 'closed');
    }
    ws.serializeAttachment({ ...att, authed: true, seat, guestId } satisfies SocketAttachment);
    this.state.lastActivity = Date.now();
    await this.save(false);
    await this.broadcast(); // presence update for everyone, full snapshot for the new socket
    await this.reschedule();
  }

  // ------------------------------------------------------------------ message handling

  private async handle(ws: WebSocket, seat: number, msg: Msg): Promise<void> {
    const s = this.state!;
    const now = Date.now();
    if (s.closed && msg.t !== 'ping') return this.sendErr(ws, 'room_closed', 'This room is closed.');
    switch (msg.t) {
      case 'ping':
        return this.sendRaw(ws, { t: 'pong', clientTs: typeof msg.ts === 'number' ? msg.ts : 0, serverNow: now });

      case 'ready': {
        const res = E.setReady(s, seat, msg.ready === true, now);
        if (!res.ok) return this.fail(ws, res);
        if (res.started && s.game !== 'wordduel') { // mini games have no secret-word step: they start right away
          await this.d1(() => markMatchStarted(this.env.DB, s));
          await this.d1(() => setRoomStatus(this.env.DB, s.code, 'playing', now));
        }
        await this.save();
        await this.broadcast();
        if (res.started && s.game !== 'wordduel') this.sendAll({ t: 'event', kind: 'match_started', turn: s.turn });
        return;
      }

      case 'word': {
        const res = E.submitWord(s, seat, msg.word, now);
        if (!res.ok) return this.fail(ws, res);
        if (res.started) await this.d1(() => markMatchStarted(this.env.DB, s));
        await this.save();
        await this.broadcast();
        if (res.started) {
          await this.d1(() => setRoomStatus(this.env.DB, s.code, 'playing', now));
          this.sendAll({ t: 'event', kind: 'match_started', turn: s.turn });
        }
        return;
      }

      case 'guess': {
        const res = E.guess(s, seat, msg.letter, now);
        if (!res.ok) return this.fail(ws, res);
        await this.save();
        await this.broadcast();
        this.sendAll({ t: 'event', kind: 'guess', seat, letter: res.letter, hit: res.hit, count: res.positions.length });
        if (res.finished) await this.onFinished(now);
        return;
      }

      case 'hint_request': {
        const res = E.requestHint(s, seat, msg.type, now, crypto.randomUUID());
        if (!res.ok) return this.fail(ws, res);
        await this.save();
        await this.reschedule();
        await this.broadcast();
        this.send(E.targetOf(s, seat), { t: 'event', kind: 'hint_incoming', type: res.request.type, from: s.players[seat].nickname });
        return;
      }

      case 'hint_ack': {
        const res = E.ackHint(s, seat, msg.requestId, now);
        if (!res.ok) return this.fail(ws, res);
        if (res.changed) {
          await this.save(false);
          this.send(res.request.requester, { t: 'event', kind: 'hint_received', requestId: res.request.id, type: res.request.type });
          await this.broadcast();
        }
        return;
      }

      case 'hint_respond': {
        const resp: E.HintResponse = msg.action === 'decline' ? { action: 'decline' } : { action: 'submit', synonym: msg.synonym, letter: msg.letter };
        const res = E.respondHint(s, seat, msg.requestId, resp, now);
        if (!res.ok) {
          if (res.code === 'request_expired' || res.code === 'no_letters') {
            await this.save();
            await this.broadcast();
          }
          return this.fail(ws, res);
        }
        await this.save();
        const r = res.request;
        await this.broadcast();
        if (r.status === 'declined') this.send(r.requester, { t: 'event', kind: 'hint_declined', requestId: r.id, type: r.type });
        else if (r.type === 'synonym') this.send(r.requester, { t: 'event', kind: 'hint_delivered', type: 'synonym', hint: r.payload });
        else this.send(r.requester, { t: 'event', kind: 'hint_delivered', type: 'letter', hint: r.payload, count: res.revealed!.positions.length });
        return;
      }

      case 'hint_cancel': {
        const res = E.cancelHint(s, seat, msg.requestId, now);
        if (!res.ok) return this.fail(ws, res);
        await this.save();
        await this.broadcast();
        this.send(E.targetOf(s, seat), { t: 'event', kind: 'hint_cancelled', requestId: res.request.id });
        return;
      }

      case 'chat': {
        if (!this.chatLimiter.allow(s.players[seat].id)) return this.sendErr(ws, 'rate_limited', 'You are sending messages too fast.');
        const res = E.addChat(s, seat, msg.text, now, crypto.randomUUID());
        if (!res.ok) return this.fail(ws, res);
        await this.save();
        this.sendAll({ t: 'chat', message: res.message });
        await this.d1(() => insertChat(this.env.DB, s, seat, res.message.text, now));
        return;
      }

      case 'music': {
        const tracks = await this.getTracks();
        const cmd: E.MusicCommand =
          msg.action === 'select' ? { action: 'select', trackId: msg.trackId }
          : msg.action === 'ended' ? { action: 'ended', trackId: msg.trackId }
          : msg.action === 'seek' ? { action: 'seek', toMs: msg.toMs }
          : msg.action === 'skip' ? { action: 'skip', deltaMs: msg.deltaMs }
          : msg.action === 'play' || msg.action === 'pause' || msg.action === 'next' || msg.action === 'prev' ? { action: msg.action }
          : ({ action: 'bad' } as unknown as E.MusicCommand);
        const res = E.applyMusic(s, cmd, tracks, now);
        if (!res.ok) return this.fail(ws, res);
        if (res.changed) {
          await this.save();
          await this.broadcast();
        }
        return;
      }

      case 'mg': {
        const out = miniAction(s, seat, msg as { a?: unknown }, now);
        if ('ok' in out) return this.fail(ws, out);
        if (out.relay) for (const to of out.relay.to) this.send(to, out.relay.payload);
        if (out.light) {
          for (let i = 0; i < s.players.length; i++) this.send(i, { t: 'mgv', mini: miniView(s, i, now) });
          if (now - this.lastSave > 1500) await this.save(false);
        } else if (out.changed) {
          await this.save();
          await this.afterMini(out, now);
        } else if (out.relay && now - this.lastSave > 2000) await this.save(false); // strokes: persist now and then
        return;
      }

      case 'play_again': {
        const newId = crypto.randomUUID();
        const res = E.playAgain(s, seat, newId, now);
        if (!res.ok) return this.fail(ws, res);
        if (res.restarted) {
          await this.d1(() => insertRematch(this.env.DB, s, now));
          if (s.game === 'wordduel') await this.d1(() => setRoomStatus(this.env.DB, s.code, 'waiting', now, newId));
          else {
            await this.d1(() => markMatchStarted(this.env.DB, s));
            await this.d1(() => setRoomStatus(this.env.DB, s.code, 'playing', now, newId));
          }
        }
        await this.save();
        await this.broadcast();
        if (res.restarted) this.sendAll({ t: 'event', kind: 'rematch', game: s.game });
        return;
      }

      default:
        return this.sendErr(ws, 'unknown_type', 'Unknown message type.');
    }
  }

  /** Common tail for anything a mini game did to the state: tell the players, then record the result if it ended. */
  private async afterMini(out: MiniOutcome, now: number): Promise<void> {
    await this.broadcast();
    for (const ev of out.events) this.sendAll({ t: 'event', kind: 'mg', ev });
    if (out.finished) await this.onFinished(now);
  }

  private async onFinished(now: number): Promise<void> {
    const s = this.state!;
    await this.d1(() => persistMatch(this.env.DB, s, 'completed', now));
    this.sendAll({ t: 'event', kind: 'finished', winner: s.winner });
    await this.reschedule();
  }

  private async close(reason: string): Promise<void> {
    const s = this.state;
    if (!s || s.closed) return;
    const now = Date.now();
    const abandoned = E.closeRoom(s, reason, now);
    if (abandoned) await this.d1(() => persistMatch(this.env.DB, s, 'abandoned', now));
    else await this.d1(() => setRoomStatus(this.env.DB, s.code, 'closed', now));
    await this.save(false);
    this.sendAll({ t: 'event', kind: 'room_closed', reason });
    await this.broadcast();
    for (const ws of this.ctx.getWebSockets()) ws.close(4410, 'room closed');
    await this.ctx.storage.setAlarm(now + PURGE_AFTER_MS);
  }

  // ------------------------------------------------------------------ plumbing

  private inspect() {
    const s = this.state!;
    const connected = this.connected();
    return {
      ok: true,
      code: s.code, game: s.game, maxPlayers: E.capacity(s), matchId: s.matchId, phase: s.phase, closed: s.closed, closedReason: s.closedReason,
      createdAt: s.createdAt, startedAt: s.startedAt, lastActivity: s.lastActivity, turn: s.turn, turnNumber: s.turnNumber,
      players: s.players.map((p, i) => ({
        nickname: p.nickname, avatar: p.avatar, connected: connected[i], ready: p.ready, wordSubmitted: !!p.word,
        attempts: p.attempts, correct: p.correct, wrong: p.wrong, synonymHints: p.synonymsReceived, letterHints: p.lettersReceived,
      })),
      openHintRequests: s.requests.filter((r) => r.status === 'pending' || r.status === 'accepted').length,
      chatMessages: s.chat.length,
      music: s.music,
      // NOTE: secret words are deliberately never exposed, not even to admins.
    };
  }

  private connected(): boolean[] {
    const out: boolean[] = (this.state?.players ?? []).map(() => false);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.authed && att.seat >= 0) out[att.seat] = true;
    }
    return out;
  }

  private async getTracks(): Promise<TrackRef[]> {
    const now = Date.now();
    if (this.tracks && now - this.tracks.at < TRACK_CACHE_MS) return this.tracks.list;
    try {
      const { results } = await this.env.DB
        .prepare(
          `SELECT t.id, t.title, c.name AS category, t.url FROM music_tracks t JOIN music_categories c ON c.id = t.category_id
            WHERE t.enabled = 1 ORDER BY c.sort_order, t.sort_order, t.title`,
        )
        .all<TrackRef>();
      this.tracks = { at: now, list: results ?? [] };
    } catch (e) {
      console.error('track load failed', e);
      this.tracks = this.tracks ?? { at: now, list: [] };
    }
    return this.tracks.list;
  }

  private async view(seat: number, connected: boolean[], now: number) {
    const snap = E.snapshotFor(this.state!, seat, connected, now);
    const tracks = this.state!.settings.musicEnabled ? await this.getTracks() : [];
    const track = tracks.find((t) => t.id === snap.music.trackId) ?? null;
    return { t: 'state', state: { ...snap, music: { ...snap.music, track } } };
  }

  private async broadcast(): Promise<void> {
    if (!this.state) return;
    const now = Date.now();
    const connected = this.connected();
    const cache = new Map<number, string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att?.authed || att.seat < 0) continue;
      let payload = cache.get(att.seat);
      if (!payload) {
        payload = JSON.stringify(await this.view(att.seat, connected, now));
        cache.set(att.seat, payload);
      }
      try { ws.send(payload); } catch { /* socket closing */ }
    }
  }

  private send(seat: number, payload: object) {
    const text = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.authed && att.seat === seat) try { ws.send(text); } catch { /* closing */ }
    }
  }

  private sendAll(payload: object) {
    const n = this.state?.players.length ?? 2;
    for (let i = 0; i < n; i++) this.send(i, payload);
  }

  private sendRaw(ws: WebSocket, payload: object) {
    try { ws.send(JSON.stringify(payload)); } catch { /* closing */ }
  }

  private sendErr(ws: WebSocket, code: string, message: string) {
    this.sendRaw(ws, { t: 'error', code, message });
  }

  private fail(ws: WebSocket, res: E.Fail) {
    this.sendErr(ws, res.code, res.message);
  }

  private reply(body: object, status = 200): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }

  private async save(bumpAlarm = true): Promise<void> {
    this.lastSave = Date.now();
    await this.ctx.storage.put('room', this.state);
    if (bumpAlarm) await this.reschedule();
  }

  /** D1 problems must never break a running match; log and continue. */
  private async d1(fn: () => Promise<unknown>): Promise<void> {
    try { await fn(); } catch (e) { console.error('D1 write failed', e); }
  }

  /** One alarm drives hint expiry, auth timeouts, idle cleanup and storage purge. */
  private async reschedule(): Promise<void> {
    const s = this.state;
    if (!s) return;
    const times: number[] = [];
    if (s.closed) {
      if (s.closedAt !== null) times.push(s.closedAt + PURGE_AFTER_MS);
    } else {
      for (const r of s.requests) if (r.status === 'pending' || r.status === 'accepted') times.push(r.expiresAt);
      times.push(s.lastActivity + IDLE_TTL_MS);
      const d = miniDeadline(s);
      if (d !== null) times.push(d);
    }
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att && !att.authed) times.push(att.connectedAt + AUTH_TIMEOUT_MS);
    }
    if (times.length) await this.ctx.storage.setAlarm(Math.max(Date.now() + 50, Math.min(...times)));
  }
}
