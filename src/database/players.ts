import { randomToken, sha256Hex } from '../utils/crypto';

export interface GuestIdentity {
  id: string;
  /** Only present when a brand-new guest was minted (the browser must store it). */
  token?: string;
}

export async function findGuestIdByToken(db: D1Database, token: unknown): Promise<string | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 128) return null;
  const row = await db.prepare('SELECT id FROM players WHERE token_hash = ?1').bind(await sha256Hex(token)).first<{ id: string }>();
  return row?.id ?? null;
}

/** Re-use the guest behind `token` or mint a new guest identity. Updates nickname/avatar. */
export async function upsertGuest(db: D1Database, a: { token?: unknown; nickname: string; avatar: string; now: number }): Promise<GuestIdentity> {
  const existing = await findGuestIdByToken(db, a.token);
  if (existing) {
    await db.prepare('UPDATE players SET nickname = ?1, avatar = ?2, last_seen = ?3 WHERE id = ?4').bind(a.nickname, a.avatar, a.now, existing).run();
    return { id: existing };
  }
  const id = crypto.randomUUID();
  const token = randomToken(32);
  await db
    .prepare('INSERT INTO players (id, token_hash, nickname, avatar, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?5)')
    .bind(id, await sha256Hex(token), a.nickname, a.avatar, a.now)
    .run();
  return { id, token };
}
