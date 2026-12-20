// Runs the REAL Worker + GameRoom Durable Object code in Node:
//  - D1 is emulated on node:sqlite (real SQLite engine, real migration file)
//  - Durable Object storage / hibernatable WebSockets / alarms are small in-memory fakes
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import worker from '../../src/index';
import { GameRoom } from '../../src/durable-objects/GameRoom';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// ---- allow `new Response(null, {status: 101, webSocket})` like the Workers runtime
const RealResponse = globalThis.Response;
class WsAwareResponse extends RealResponse {
  webSocket?: unknown;
  constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
    if (init?.status === 101) {
      super(null, { ...init, status: 200 });
      Object.defineProperty(this, 'status', { value: 101 });
      this.webSocket = init.webSocket;
    } else super(body, init);
  }
}
(globalThis as any).Response = WsAwareResponse;

// ---- D1 over node:sqlite
// Older Node versions (22.5 - 22.12) fail with "column index out of range" when a statement uses numbered placeholders (?1, ?2, ?1 again...)
// and the values are passed positionally. So every statement is rewritten to plain "?" placeholders with the values expanded in order of use:
// the same SQL behaves identically on every Node version that has node:sqlite.
function expand(sql: string, params: unknown[]): { sql: string; params: unknown[] } {
  if (!/\?\d/.test(sql)) return { sql, params }; // only statements with numbered placeholders need the rewrite
  const out: unknown[] = [];
  let top = 0; // SQLite rule: a plain "?" takes the number after the highest one used so far (so "?1 ... IN (?, ?)" means 1, 2, 3)
  // quoted text ('...?v=1') is skipped: a ? inside a string literal is not a placeholder
  const text = sql.replace(/('(?:[^']|'')*')|\?(\d+)?/g, (m, quoted, n) => {
    if (quoted) return m;
    const i = n ? Number(n) : top + 1; top = Math.max(top, i); out.push(params[i - 1]); return '?';
  });
  return { sql: text, params: out };
}
/** node:sqlite with the placeholder rewrite above, for the tests that talk to SQLite directly. */
function compat(raw: DatabaseSync) {
  return {
    exec: (sql: string) => raw.exec(sql),
    prepare: (sql: string) => ({
      run: (...p: unknown[]) => { const e = expand(sql, p); return raw.prepare(e.sql).run(...(e.params as any[])); },
      get: (...p: unknown[]) => { const e = expand(sql, p); return raw.prepare(e.sql).get(...(e.params as any[])); },
      all: (...p: unknown[]) => { const e = expand(sql, p); return raw.prepare(e.sql).all(...(e.params as any[])); },
    }),
  };
}
class Stmt {
  constructor(private db: ReturnType<typeof compat>, private sql: string, private params: unknown[] = []) {}
  bind(...p: unknown[]) { return new Stmt(this.db, this.sql, p.map((v) => (v === undefined ? null : v))); }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params) as { changes: number | bigint };
    return { results: [], success: true, meta: { changes: Number(r.changes) } };
  }
  async all<T>() {
    const rows = this.db.prepare(this.sql).all(...this.params) as T[];
    return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: 0 } };
  }
  async first<T>() {
    const row = this.db.prepare(this.sql).get(...this.params) as T | undefined;
    return row ? ({ ...row } as T) : null;
  }
}
export function createDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  for (const f of readdirSync(join(root, 'migrations')).filter((n) => n.endsWith('.sql')).sort()) raw.exec(readFileSync(join(root, 'migrations', f), 'utf8'));
  const sqlite = compat(raw);
  return {
    sqlite,
    prepare: (sql: string) => new Stmt(sqlite, sql),
    async batch(stmts: Stmt[]) {
      sqlite.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec('COMMIT');
        return out;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

// ---- Fake hibernatable WebSockets
export class FakeSocket {
  peer!: FakeSocket;
  attachment: unknown = null;
  closed: { code?: number; reason?: string } | null = null;
  inbox: any[] = [];
  onSend?: (data: string) => void;
  onClose?: (code?: number, reason?: string) => void;
  constructor(public role: 'server' | 'client', private hub: Hub) {}
  accept() {}
  serializeAttachment(v: unknown) { this.attachment = JSON.parse(JSON.stringify(v)); }
  deserializeAttachment() { return this.attachment; }
  send(data: string) {
    if (this.closed) throw new Error('socket closed');
    if (this.role === 'server') {
      this.peer.inbox.push(JSON.parse(data));
      this.peer.onSend?.(data);
    } else {
      this.hub.dispatch(this.peer, data);
    }
  }
  close(code?: number, reason?: string) {
    if (this.closed) return;
    this.closed = { code, reason };
    if (!this.peer.closed) {
      this.peer.closed = { code, reason };
      this.peer.onClose?.(code, reason);
    }
    if (this.role === 'client') this.hub.closed(this.peer);
  }
}

class Hub {
  pending: Promise<unknown>[] = [];
  rooms = new Map<FakeSocket, GameRoom>();
  ready = new Map<GameRoom, Promise<unknown>>();
  dispatch(server: FakeSocket, data: string) {
    const room = this.rooms.get(server)!;
    this.pending.push((this.ready.get(room) ?? Promise.resolve()).then(() => room.webSocketMessage(server as any, data)));
  }
  closed(server: FakeSocket) {
    const room = this.rooms.get(server);
    if (room) this.pending.push(room.webSocketClose(server as any));
  }
  async settle() {
    for (let i = 0; i < 6; i++) {
      const p = this.pending.splice(0);
      await Promise.all(p);
      await new Promise((r) => setImmediate(r));
    }
  }
}

export interface TestEnv { ip: string; DB: any; GAME_ROOM: any; ASSETS: any; ADMIN_USERNAME: string; ADMIN_PASSWORD: string; SESSION_SECRET: string; hub: Hub; rooms: Map<string, GameRoom>; storages: Map<string, Map<string, unknown>>; alarms: Map<string, number | null> }

let ipCounter = 1;
export function createEnv(overrides: Partial<TestEnv> = {}): TestEnv {
  const hub = new Hub();
  const rooms = new Map<string, GameRoom>();
  const storages = new Map<string, Map<string, unknown>>();
  const alarms = new Map<string, number | null>();
  const socketsById = new Map<string, FakeSocket[]>(); // hibernated sockets survive a Durable Object restart
  const env: any = {
    DB: createDb(),
    ASSETS: { fetch: async () => new Response('asset') },
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'correct horse battery',
    SESSION_SECRET: 'test-secret-test-secret-test-secret-123',
    ip: `10.0.${Math.floor(ipCounter / 250)}.${ipCounter++ % 250}`,
    hub, rooms, storages, alarms,
    ...overrides,
  };
  env.GAME_ROOM = {
    idFromName: (n: string) => n,
    get: (id: string) => ({
      fetch: async (input: string | Request, init?: RequestInit) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const room = getRoom(id);
        await hub.ready.get(room);
        return room.fetch(req);
      },
    }),
  };
  function getRoom(id: string): GameRoom {
    let room = rooms.get(id);
    if (room) return room;
    const store = storages.get(id) ?? new Map();
    storages.set(id, store);
    const sockets: FakeSocket[] = socketsById.get(id) ?? [];
    socketsById.set(id, sockets);
    let pendingReady: Promise<unknown> = Promise.resolve();
    const ctx: any = {
      storage: {
        get: async (k: string) => (store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined),
        put: async (k: string, v: unknown) => { store.set(k, JSON.parse(JSON.stringify(v))); },
        setAlarm: async (t: number) => { alarms.set(id, t); },
        deleteAll: async () => { store.clear(); },
      },
      blockConcurrencyWhile: (f: () => Promise<unknown>) => { pendingReady = f(); return pendingReady; },
      acceptWebSocket: (ws: FakeSocket) => { sockets.push(ws); hub.rooms.set(ws, room!); },
      getWebSockets: () => sockets.filter((s) => !s.closed),
    };
    room = new GameRoom(ctx, env);
    hub.ready.set(room, pendingReady);
    for (const sock of sockets) hub.rooms.set(sock, room);
    rooms.set(id, room);
    return room;
  }
  // Replace the global WebSocketPair used by GameRoom.upgrade()
  (globalThis as any).WebSocketPair = function () {
    const server = new FakeSocket('server', hub);
    const client = new FakeSocket('client', hub);
    server.peer = client;
    client.peer = server;
    return { 0: client, 1: server };
  };
  return env;
}

export async function api(env: TestEnv, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await worker.fetch(
    new Request(`https://wordduel.test${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': env.ip, ...headers },
    }),
    env as any,
  );
  let data: any = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

export interface Player {
  name: string; token: string; guestId: string; code: string; seat: number;
  ws: FakeSocket; msgs: any[]; state(): any; events(kind?: string): any[]; send(m: object): Promise<void>; errors(): any[]; clear(): void;
}

export async function connect(env: TestEnv, code: string, token: string, name = 'p'): Promise<Player> {
  const res = await worker.fetch(new Request(`https://wordduel.test/ws/${code}`, { headers: { Upgrade: 'websocket' } }), env as any);
  if (res.status !== 101) throw new Error(`ws upgrade failed: ${res.status}`);
  const client = (res as any).webSocket as FakeSocket;
  const p: any = { name, token, code, ws: client, msgs: client.inbox };
  p.state = () => [...client.inbox].reverse().find((m) => m.t === 'state')?.state;
  p.events = (kind?: string) => client.inbox.filter((m) => m.t === 'event' && (!kind || m.kind === kind));
  p.errors = () => client.inbox.filter((m) => m.t === 'error');
  p.clear = () => { client.inbox.length = 0; };
  p.send = async (m: object) => { client.send(JSON.stringify(m)); await env.hub.settle(); };
  await p.send({ t: 'auth', token });
  return p as Player;
}

/** Create a room and join a second player; returns both with open sockets. */
export async function startRoom(env: TestEnv, a = 'Alice', b = 'Bob', game?: string) {
  const c = await api(env, 'POST', '/api/rooms', { nickname: a, avatar: 'fox', game });
  if (c.status !== 200) throw new Error(JSON.stringify(c.data));
  const j = await api(env, 'POST', '/api/rooms/join', { code: c.data.code, nickname: b, avatar: 'cat' });
  if (j.status !== 200) throw new Error(JSON.stringify(j.data));
  const p1 = await connect(env, c.data.code, c.data.token, a);
  const p2 = await connect(env, c.data.code, j.data.token, b);
  p1.guestId = c.data.guestId; p2.guestId = j.data.guestId;
  p1.seat = 0; p2.seat = 1;
  return { code: c.data.code as string, p1, p2 };
}

/** Lobby -> words -> playing. Returns who moves first. */
export async function beginMatch(env: TestEnv, p1: Player, p2: Player, w1 = 'BANANA', w2 = 'HAPPY') {
  await p1.send({ t: 'ready', ready: true });
  await p2.send({ t: 'ready', ready: true });
  await p1.send({ t: 'word', word: w1 });
  await p2.send({ t: 'word', word: w2 });
  const first = p1.state().turn as number;
  return { first, firstP: first === 0 ? p1 : p2, secondP: first === 0 ? p2 : p1 };
}
/** Create a room for `n` players (2-4) and join the others; returns every player with an open socket. */
export async function startRoomN(env: TestEnv, game: string | undefined, n: number, names = ['Alice', 'Bob', 'Cara', 'Dan']) {
  const c = await api(env, 'POST', '/api/rooms', { nickname: names[0], avatar: 'fox', game, maxPlayers: n });
  if (c.status !== 200) throw new Error(JSON.stringify(c.data));
  const joins = [] as { token: string; guestId: string }[];
  for (let i = 1; i < n; i++) {
    const j = await api(env, 'POST', '/api/rooms/join', { code: c.data.code, nickname: names[i], avatar: 'cat' });
    if (j.status !== 200) throw new Error(JSON.stringify(j.data));
    joins.push({ token: j.data.token, guestId: j.data.guestId });
  }
  const ps: Player[] = [];
  ps.push(await connect(env, c.data.code, c.data.token, names[0]));
  ps[0].guestId = c.data.guestId; ps[0].seat = 0;
  for (let i = 1; i < n; i++) { const p = await connect(env, c.data.code, joins[i - 1].token, names[i]); p.guestId = joins[i - 1].guestId; p.seat = i; ps.push(p); }
  return { code: c.data.code as string, ps };
}
export { worker };
