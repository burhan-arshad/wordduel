import { parseSettings, type Settings } from '../game/settings';

export async function loadSettings(db: D1Database): Promise<Settings> {
  const { results } = await db.prepare('SELECT key, value FROM game_settings').all<{ key: string; value: string }>();
  return parseSettings(results ?? []);
}

export async function saveSettings(db: D1Database, changes: Record<string, string>, now: number): Promise<void> {
  const stmts = Object.entries(changes).map(([k, v]) =>
    db
      .prepare('INSERT INTO game_settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3')
      .bind(k, v, now),
  );
  if (stmts.length) await db.batch(stmts);
}
