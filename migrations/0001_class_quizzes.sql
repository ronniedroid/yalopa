-- Class quiz sessions. Deleted with their players and answers after 30 days.
CREATE TABLE sessions (
  id         INTEGER PRIMARY KEY,
  code       TEXT    NOT NULL UNIQUE,          -- join code shown to students, e.g. K7QF
  quiz_id    TEXT    NOT NULL,                 -- file name in src/content/quizzes
  quiz_title TEXT    NOT NULL,
  topic      TEXT    NOT NULL,                 -- 'all' or a topic key
  count      INTEGER NOT NULL,                 -- questions per student (0 = all)
  timer      INTEGER NOT NULL,                 -- seconds per question (0 = no timer)
  status     TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ended')),
  created_at INTEGER NOT NULL,                 -- epoch ms
  ended_at   INTEGER
);
CREATE INDEX sessions_created ON sessions (created_at);

CREATE TABLE players (
  id           INTEGER PRIMARY KEY,
  session_id   INTEGER NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  name_key     TEXT    NOT NULL,               -- lower-cased name, to stop duplicates
  token_hash   TEXT,                           -- SHA-256 of the player's secret token
  allow_rejoin INTEGER NOT NULL DEFAULT 0,     -- teacher lets this name join again from another device
  round        TEXT    NOT NULL,               -- JSON: this player's questions, options already shuffled
  progress     INTEGER NOT NULL DEFAULT 0,     -- index of the next question to answer
  served_at    INTEGER,                        -- when the current question was first shown (epoch ms)
  joined_at    INTEGER NOT NULL,
  finished_at  INTEGER,
  UNIQUE (session_id, name_key)
);
CREATE INDEX players_session ON players (session_id);

CREATE TABLE answers (
  player_id   INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,                -- position in the player's round
  qkey        TEXT    NOT NULL,                -- identifies the question across players
  picked      INTEGER NOT NULL,                -- option index in the player's order, -1 = time ran out
  correct     INTEGER NOT NULL,                -- 0 or 1
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, idx)
);
