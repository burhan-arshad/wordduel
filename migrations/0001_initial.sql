-- WordDuel initial schema (Cloudflare D1 / SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE players (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  avatar TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE rooms (
  code TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  creator_id TEXT NOT NULL REFERENCES players(id),
  status TEXT NOT NULL CHECK (status IN ('waiting','playing','finished','closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_rooms_status ON rooms(status);

CREATE TABLE game_matches (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  player1_id TEXT NOT NULL REFERENCES players(id),
  player2_id TEXT REFERENCES players(id),
  player1_nickname TEXT NOT NULL,
  player2_nickname TEXT,
  status TEXT NOT NULL CHECK (status IN ('waiting','playing','completed','abandoned')),
  winner_id TEXT REFERENCES players(id),
  loser_id TEXT REFERENCES players(id),
  started_at INTEGER,
  ended_at INTEGER,
  duration_seconds INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_matches_status ON game_matches(status);
CREATE INDEX idx_matches_created ON game_matches(created_at);
CREATE INDEX idx_matches_room ON game_matches(room_code);
CREATE INDEX idx_matches_p1 ON game_matches(player1_id);
CREATE INDEX idx_matches_p2 ON game_matches(player2_id);

CREATE TABLE match_statistics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id),
  seat INTEGER NOT NULL CHECK (seat IN (0,1)),
  attempts INTEGER NOT NULL DEFAULT 0,
  correct_guesses INTEGER NOT NULL DEFAULT 0,
  incorrect_guesses INTEGER NOT NULL DEFAULT 0,
  synonym_hints_used INTEGER NOT NULL DEFAULT 0,
  letter_hints_used INTEGER NOT NULL DEFAULT 0,
  won INTEGER NOT NULL DEFAULT 0 CHECK (won IN (0,1)),
  UNIQUE (match_id, player_id)
);
CREATE INDEX idx_stats_player ON match_statistics(player_id);

CREATE TABLE letter_guesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id),
  letter TEXT NOT NULL CHECK (length(letter) = 1),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0,1)),
  turn_number INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (match_id, turn_number)
);

CREATE TABLE hint_requests (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES players(id),
  responder_id TEXT NOT NULL REFERENCES players(id),
  hint_type TEXT NOT NULL CHECK (hint_type IN ('synonym','letter')),
  payload TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','accepted','completed','declined','expired','cancelled')),
  requested_at INTEGER NOT NULL,
  responded_at INTEGER,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_hints_match ON hint_requests(match_id);

CREATE TABLE chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL REFERENCES game_matches(id) ON DELETE CASCADE,
  room_code TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id),
  nickname TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_chat_match ON chat_messages(match_id);

CREATE TABLE music_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE music_tracks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES music_categories(id),
  url TEXT NOT NULL,
  license TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_tracks_enabled ON music_tracks(enabled, sort_order);

CREATE TABLE game_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('improvement','bug','feature','general')),
  message TEXT NOT NULL,
  nickname TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewed','resolved')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_feedback_status ON feedback(status, created_at);

CREATE TABLE admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login INTEGER
);

CREATE TABLE admin_login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  success INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts ON admin_login_attempts(ip, created_at);

CREATE TABLE admin_activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER REFERENCES admin_users(id),
  admin_username TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_logs_created ON admin_activity_logs(created_at);

-- Seed data ------------------------------------------------------------
INSERT INTO music_categories (id, name, sort_order) VALUES
  ('pakistani', 'Pakistani', 1),
  ('indian', 'Indian', 2),
  ('instrumental', 'Instrumental', 3);

-- Original, synthesized instrumental loops generated by scripts/generate-music.mjs (no third-party copyright).
INSERT INTO music_tracks (id, title, category_id, url, license, enabled, sort_order, created_at) VALUES
  ('trk_ambient_drift', 'Ambient Drift', 'instrumental', '/music/ambient-drift.wav', 'Original work, generated for WordDuel', 1, 1, 0),
  ('trk_night_pulse', 'Night Pulse', 'instrumental', '/music/night-pulse.wav', 'Original work, generated for WordDuel', 1, 2, 0),
  ('trk_sunrise_keys', 'Sunrise Keys', 'instrumental', '/music/sunrise-keys.wav', 'Original work, generated for WordDuel', 1, 3, 0);
