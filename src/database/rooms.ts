export type RoomStatus = 'waiting' | 'playing' | 'finished' | 'closed';

export async function countActiveRooms(db: D1Database): Promise<number> {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM rooms WHERE status IN ('waiting','playing')").first<{ n: number }>();
  return r?.n ?? 0;
}

export async function createRoomRows(
  db: D1Database,
  a: { code: string; matchId: string; creatorId: string; nickname: string; now: number; game?: string },
): Promise<boolean> {
  try {
    await db.batch([
      db.prepare("INSERT INTO rooms (code, match_id, creator_id, status, created_at, updated_at, game) VALUES (?1, ?2, ?3, 'waiting', ?4, ?4, ?5)").bind(a.code, a.matchId, a.creatorId, a.now, a.game ?? 'wordduel'),
      db
        .prepare("INSERT INTO game_matches (id, room_code, player1_id, player1_nickname, status, created_at, game) VALUES (?1, ?2, ?3, ?4, 'waiting', ?5, ?6)")
        .bind(a.matchId, a.code, a.creatorId, a.nickname, a.now, a.game ?? 'wordduel'),
    ]);
    return true;
  } catch (e) {
    if (String(e).includes('UNIQUE')) return false; // code collision, caller retries
    throw e;
  }
}

/** A custom code can be reused once its old room has been closed and its Durable Object storage purged (10 min). */
export const CODE_REUSE_AFTER_MS = 15 * 60 * 1000;
export async function releaseClosedCode(db: D1Database, code: string, now: number): Promise<void> {
  await db.prepare("DELETE FROM rooms WHERE code = ?1 AND status = 'closed' AND updated_at < ?2").bind(code, now - CODE_REUSE_AFTER_MS).run();
}

export async function getRoom(db: D1Database, code: string) {
  return db.prepare('SELECT code, match_id, status, created_at, game FROM rooms WHERE code = ?1').bind(code).first<{ code: string; match_id: string; status: RoomStatus; created_at: number; game: string }>();
}

export async function setRoomStatus(db: D1Database, code: string, status: RoomStatus, now: number, matchId?: string): Promise<void> {
  if (matchId) {
    await db.prepare('UPDATE rooms SET status = ?1, match_id = ?2, updated_at = ?3 WHERE code = ?4').bind(status, matchId, now, code).run();
  } else {
    await db.prepare('UPDATE rooms SET status = ?1, updated_at = ?2 WHERE code = ?3').bind(status, now, code).run();
  }
}

export async function listActiveRooms(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT r.code, r.status, r.created_at, r.updated_at, m.player1_nickname AS p1, m.player2_nickname AS p2
         FROM rooms r JOIN game_matches m ON m.id = r.match_id
        WHERE r.status IN ('waiting','playing') ORDER BY r.updated_at DESC LIMIT 200`,
    )
    .all();
  return results ?? [];
}
