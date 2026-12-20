-- 2 to 4 players per room. Existing rows are two-player matches.
ALTER TABLE game_matches ADD COLUMN player_count INTEGER NOT NULL DEFAULT 2;
ALTER TABLE game_matches ADD COLUMN player3_nickname TEXT;
ALTER TABLE game_matches ADD COLUMN player4_nickname TEXT;

-- match_statistics.seat was limited to seats 0 and 1 by a CHECK constraint. SQLite cannot change a CHECK, so rebuild the table.
CREATE TABLE match_statistics_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id),
  seat INTEGER NOT NULL CHECK (seat IN (0,1,2,3)),
  attempts INTEGER NOT NULL DEFAULT 0,
  correct_guesses INTEGER NOT NULL DEFAULT 0,
  incorrect_guesses INTEGER NOT NULL DEFAULT 0,
  synonym_hints_used INTEGER NOT NULL DEFAULT 0,
  letter_hints_used INTEGER NOT NULL DEFAULT 0,
  won INTEGER NOT NULL DEFAULT 0 CHECK (won IN (0,1)),
  UNIQUE (match_id, player_id)
);
INSERT INTO match_statistics_new (id, match_id, player_id, seat, attempts, correct_guesses, incorrect_guesses, synonym_hints_used, letter_hints_used, won)
  SELECT id, match_id, player_id, seat, attempts, correct_guesses, incorrect_guesses, synonym_hints_used, letter_hints_used, won FROM match_statistics;
DROP TABLE match_statistics;
ALTER TABLE match_statistics_new RENAME TO match_statistics;
CREATE INDEX idx_stats_player ON match_statistics(player_id);
