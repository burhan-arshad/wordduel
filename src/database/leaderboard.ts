export interface LeaderRow {
  player_id: string;
  nickname: string;
  avatar: string;
  played: number;
  wins: number;
  losses: number;
  best_attempts: number | null;
  avg_attempts: number | null;
  fastest_win_seconds: number | null;
  win_pct: number;
}

/**
 * Ranking: fewer attempts in winning matches (best), then more wins, then faster winning time.
 * Players without any win are listed after the ranked players. Only completed matches count.
 */
export async function getLeaderboard(db: D1Database, limit = 50, game = 'wordduel'): Promise<LeaderRow[]> {
  // WordDuel ranks by fewest attempts; the other games have no such number, so they rank by wins.
  const order = game === 'wordduel'
    ? '(best_attempts IS NULL) ASC, best_attempts ASC, wins DESC, (fastest_win_seconds IS NULL) ASC, fastest_win_seconds ASC, p.nickname ASC'
    : 'wins DESC, win_pct DESC, played ASC, p.nickname ASC';
  const { results } = await db
    .prepare(
      `SELECT p.id AS player_id, p.nickname, p.avatar,
              COUNT(*) AS played,
              SUM(s.won) AS wins,
              COUNT(*) - SUM(s.won) AS losses,
              MIN(CASE WHEN s.won = 1 THEN s.attempts END) AS best_attempts,
              ROUND(AVG(CASE WHEN s.won = 1 THEN s.attempts END), 1) AS avg_attempts,
              MIN(CASE WHEN s.won = 1 THEN m.duration_seconds END) AS fastest_win_seconds,
              ROUND(100.0 * SUM(s.won) / COUNT(*), 1) AS win_pct
         FROM match_statistics s
         JOIN game_matches m ON m.id = s.match_id AND m.status = 'completed' AND m.game = ?2
         JOIN players p ON p.id = s.player_id
        GROUP BY p.id
        ORDER BY ${order}
        LIMIT ?1`,
    )
    .bind(limit, game)
    .all<LeaderRow>();
  return results ?? [];
}
