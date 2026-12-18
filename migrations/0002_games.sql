-- Multi-game support: every room and match remembers which game it is. Existing rows are WordDuel.
ALTER TABLE rooms ADD COLUMN game TEXT NOT NULL DEFAULT 'wordduel';
ALTER TABLE game_matches ADD COLUMN game TEXT NOT NULL DEFAULT 'wordduel';
CREATE INDEX idx_matches_game ON game_matches(game);
