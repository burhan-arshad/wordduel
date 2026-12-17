// Runs the REAL Worker + GameRoom Durable Object code in Node:
//  - D1 is emulated on node:sqlite (real SQLite engine, real migration file)
//  - Durable Object storage / hibernatable WebSockets / alarms are small in-memory fakes
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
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
class Stmt {
  constructor(private db: DatabaseSync, private sql: string, private params: unknown[] = []) {}
  bind(...p: unknown[]) { return new Stmt(this.db, this.sql, p.map((v) => (v === undefined ? null : v))); }
  private prep() { return this.db.prepare(this.sql); }
  async run() {
    const r = this.prep().run(...(this.params as any[]));
    return { results: [], success: true, meta: { changes: Number(r.changes) } };
  }
  async all<T>() {
    const rows = this.prep().all(...(this.params as any[])) as T[];
    return { results: rows.map((r) => ({ ...r })), success: true, meta: { changes: 0 } };
  }
  async first<T>() {
    const row = this.prep().get(...(this.params as any[])) as T | undefined;
    return row ? ({ ...row } as T) : null;
  }
}
export function createDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(readFileSync(join(root, 'migrations/0001_initial.sql'), 'utf8'));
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
/** Minimal in-memory stand-in for an R2 bucket (put/head/get with range/delete). */
export class FakeR2 {
  objects = new Map<string, { bytes: Uint8Array; httpMetadata?: unknown }>();
  async put(key: string, value: ReadableStream | ArrayBuffer | Uint8Array | string, opts?: { httpMetadata?: unknown }) {
    let bytes: Uint8Array;
    if (typeof value === 'string') bytes = new TextEncoder().encode(value);
    else if (value instanceof Uint8Array) bytes = value;
    else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else bytes = new Uint8Array(await new Response(value as ReadableStream).arrayBuffer());
    this.objects.set(key, { bytes, httpMetadata: opts?.httpMetadata });
    return { key, size: bytes.length };
  }
  async head(key: string) { const o = this.objects.get(key); return o ? { key, size: o.bytes.length } : null; }
  async get(key: string, opts?: { range?: { offset: number; length: number } }) {
    const o = this.objects.get(key);
    if (!o) return null;
    const part = opts?.range ? o.bytes.slice(opts.range.offset, opts.range.offset + opts.range.length) : o.bytes;
    return { key, size: o.bytes.length, body: new Response(part).body! };
  }
  async delete(key: string) { this.objects.delete(key); }
}

export function createEnv(overrides: Partial<TestEnv> = {}): TestEnv {
  const hub = new Hub();
  const rooms = new Map<string, GameRoom>();
  const storages = new Map<string, Map<string, unknown>>();
  const alarms = new Map<string, number | null>();
  const socketsById = new Map<string, FakeSocket[]>(); // hibernated sockets survive a Durable Object restart
  const env: any = {
    DB: createDb(),
    MUSIC: new FakeR2(),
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
export async function startRoom(env: TestEnv, a = 'Alice', b = 'Bob') {
  const c = await api(env, 'POST', '/api/rooms', { nickname: a, avatar: 'fox' });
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
export { worker };
