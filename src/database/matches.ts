import { matchDurationSeconds, type RoomState } from '../game/engine';

/** Insert the row for a rematch (new match id in the same room). */
export async function insertRematch(db: D1Database, s: RoomState, now: number): Promise<void> {
  const [p1, p2, p3, p4] = s.players;
  await db
    .prepare(
      `INSERT INTO game_matches (id, room_code, player1_id, player2_id, player1_nickname, player2_nickname, player3_nickname, player4_nickname, player_count, status, created_at, game)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'waiting', ?10, ?11)`,
    )
    .bind(s.matchId, s.code, p1.id, p2?.id ?? null, p1.nickname, p2?.nickname ?? null, p3?.nickname ?? null, p4?.nickname ?? null, s.players.length, now, s.game)
    .run();
}

/** A player took a seat in the room (seat 1 = second player ... seat 3 = fourth player). Seat 0 is stored when the room is created. */
export async function addMatchPlayer(db: D1Database, matchId: string, seat: number, id: string, nickname: string, count: number): Promise<void> {
  if (seat === 1) await db.prepare('UPDATE game_matches SET player2_id = ?1, player2_nickname = ?2, player_count = ?3 WHERE id = ?4 AND player2_id IS NULL').bind(id, nickname, count, matchId).run();
  else if (seat === 2) await db.prepare('UPDATE game_matches SET player3_nickname = ?1, player_count = ?2 WHERE id = ?3 AND player3_nickname IS NULL').bind(nickname, count, matchId).run();
  else if (seat === 3) await db.prepare('UPDATE game_matches SET player4_nickname = ?1, player_count = ?2 WHERE id = ?3 AND player4_nickname IS NULL').bind(nickname, count, matchId).run();
}

export async function markMatchStarted(db: D1Database, s: RoomState): Promise<void> {
  await db.prepare("UPDATE game_matches SET status = 'playing', started_at = ?1 WHERE id = ?2").bind(s.startedAt, s.matchId).run();
}

/**
 * Persist the final record of a match (completed or abandoned). Idempotent: safe to call twice.
 * Only 'completed' matches count towards the leaderboard.
 */
export async function persistMatch(db: D1Database, s: RoomState, status: 'completed' | 'abandoned', now: number): Promise<void> {
  const stmts: D1PreparedStatement[] = [];
  const p2 = s.players[1];
  const completed = status === 'completed' && s.winner !== null;
  const winner = completed ? s.players[s.winner!] : null;
  // with 2 players there is exactly one loser; with 3 or 4 there are several, so no single loser is stored
  const loser = completed && s.players.length === 2 ? s.players[1 - s.winner!] : null;
  stmts.push(
    db
      .prepare(
        `UPDATE game_matches SET status = ?1, winner_id = ?2, loser_id = ?3, started_at = ?4, ended_at = ?5, duration_seconds = ?6,
                player2_id = COALESCE(player2_id, ?7), player2_nickname = COALESCE(player2_nickname, ?8),
                player3_nickname = COALESCE(player3_nickname, ?10), player4_nickname = COALESCE(player4_nickname, ?11), player_count = ?12
          WHERE id = ?9`,
      )
      .bind(status, winner?.id ?? null, loser?.id ?? null, s.startedAt, s.endedAt ?? now, matchDurationSeconds(s), p2?.id ?? null, p2?.nickname ?? null, s.matchId, s.players[2]?.nickname ?? null, s.players[3]?.nickname ?? null, s.players.length),
  );
  if (status === 'completed' || s.startedAt !== null) {
    s.players.forEach((p, seat) => {
      stmts.push(
        db
          .prepare(
            `INSERT INTO match_statistics (match_id, player_id, seat, attempts, correct_guesses, incorrect_guesses, synonym_hints_used, letter_hints_used, won)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(match_id, player_id) DO UPDATE SET attempts = ?4, correct_guesses = ?5, incorrect_guesses = ?6,
               synonym_hints_used = ?7, letter_hints_used = ?8, won = ?9`,
          )
          .bind(s.matchId, p.id, seat, p.attempts, p.correct, p.wrong, p.synonymsReceived, p.lettersReceived, completed && s.winner === seat ? 1 : 0),
      );
    });
  }
  // Multi-row inserts, chunked to stay below D1's 100 bound-parameter limit per statement.
  for (let i = 0; i < s.guessLog.length; i += 12) {
    const chunk = s.guessLog.slice(i, i + 12);
    const sql = `INSERT OR IGNORE INTO letter_guesses (match_id, player_id, letter, is_correct, turn_number, created_at) VALUES ${chunk.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`;
    stmts.push(db.prepare(sql).bind(...chunk.flatMap((g) => [s.matchId, s.players[g.seat].id, g.letter, g.hit ? 1 : 0, g.turn, g.at])));
  }
  for (const r of s.requests) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO hint_requests (id, match_id, requester_id, responder_id, hint_type, payload, status, requested_at, responded_at, expires_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
           ON CONFLICT(id) DO UPDATE SET payload = ?6, status = ?7, responded_at = ?9`,
        )
        .bind(r.id, s.matchId, s.players[r.requester].id, s.players[(r.requester + 1) % s.players.length].id, r.type, r.payload, r.status, r.createdAt, r.respondedAt, r.expiresAt),
    );
  }
  stmts.push(db.prepare("UPDATE rooms SET status = ?1, updated_at = ?2 WHERE code = ?3").bind(status === 'completed' ? 'finished' : 'closed', now, s.code));
  const ids = s.players.map((p) => p.id);
  stmts.push(db.prepare(`UPDATE players SET last_seen = ?1 WHERE id IN (${ids.map(() => '?').join(',')})`).bind(now, ...ids));
  await db.batch(stmts);
}

export async function insertChat(db: D1Database, s: RoomState, seat: number, text: string, at: number): Promise<void> {
  await db
    .prepare('INSERT INTO chat_messages (match_id, room_code, player_id, nickname, message, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(s.matchId, s.code, s.players[seat].id, s.players[seat].nickname, text, at)
    .run();
}
