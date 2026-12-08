// Database: SQLite (ingebouwd in Node 22), één bestand in de data-map.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'media'), { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'tmp'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'kring.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar TEXT,
  birthdate TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',          -- owner | mod | user
  verified INTEGER NOT NULL DEFAULT 0,
  verified_label TEXT,
  private INTEGER NOT NULL DEFAULT 0,
  banned_until INTEGER,                        -- ms timestamp; 8e15 = permanent
  ban_reason TEXT,
  country TEXT,
  lang TEXT NOT NULL DEFAULT 'en',
  consent_analytics INTEGER NOT NULL DEFAULT 0,
  consent_ads INTEGER NOT NULL DEFAULT 0,
  plus_until INTEGER,
  created_at INTEGER NOT NULL,
  last_seen INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'accepted',     -- accepted | pending
  created_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS circles (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS circle_members (
  circle_id INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (circle_id, user_id)
);
CREATE TABLE IF NOT EXISTS albums (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  join_code TEXT NOT NULL UNIQUE,
  recap_status TEXT,                            -- null | processing | ready | failed
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS album_members (
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (album_id, user_id)
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                           -- photo | reel | moment
  caption TEXT NOT NULL DEFAULT '',
  media TEXT,
  thumb TEXT,
  width INTEGER, height INTEGER, duration REAL,
  is_video INTEGER NOT NULL DEFAULT 0,
  country TEXT,
  audience TEXT NOT NULL DEFAULT 'public',      -- public | followers | circle | album
  circle_id INTEGER REFERENCES circles(id) ON DELETE SET NULL,
  album_id INTEGER REFERENCES albums(id) ON DELETE CASCADE,
  unlock_at INTEGER,
  status TEXT NOT NULL DEFAULT 'processing',    -- processing | ready | failed | hidden | removed
  ai_note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_time ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS posts_user ON posts(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS likes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE TABLE IF NOT EXISTS saves (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible',       -- visible | hidden
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_post ON comments(post_id, created_at);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_pair ON messages(from_id, to_id, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  text TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notif_user ON notifications(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  target_type TEXT NOT NULL,                    -- post | comment | user | message
  target_id INTEGER NOT NULL,
  reporter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  decision TEXT,
  ai_score TEXT,
  source TEXT NOT NULL DEFAULT 'user',          -- user | ai
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open',          -- open | resolved | dismissed
  handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  handled_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS verify_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  reason TEXT NOT NULL,
  links TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',          -- open | approved | rejected
  note TEXT,
  handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  handled_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS warnings (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS banned_emails (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  reason TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS appeals (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,                    -- ban | post | comment
  target_id INTEGER,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',          -- open | upheld | overturned
  decision TEXT,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_reports (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL UNIQUE,
  stats TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ads (
  id INTEGER PRIMARY KEY,
  advertiser TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  media TEXT, thumb TEXT, is_video INTEGER NOT NULL DEFAULT 0, width INTEGER, height INTEGER,
  link_url TEXT,
  cta TEXT NOT NULL DEFAULT 'Learn more',
  countries TEXT NOT NULL DEFAULT '',           -- comma list of ISO codes, empty = everywhere
  langs TEXT NOT NULL DEFAULT '',               -- comma list, empty = all
  placement TEXT NOT NULL DEFAULT 'both',       -- feed | reels | both
  start_at INTEGER, end_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mod_log (
  id INTEGER PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT,
  action TEXT NOT NULL,
  target TEXT,
  details TEXT,
  created_at INTEGER NOT NULL
);
`);

// Small migrations for databases made by an older version.
for (const sql of [
  'ALTER TABLE users ADD COLUMN banner TEXT',
  'ALTER TABLE users ADD COLUMN is_ai INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN song TEXT',
  'ALTER TABLE users ADD COLUMN mastodon_id TEXT',
  'ALTER TABLE posts ADD COLUMN music TEXT',
  'ALTER TABLE posts ADD COLUMN ai_generated INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN chrono_feed INTEGER NOT NULL DEFAULT 0',
]) { try { db.exec(sql); } catch { /* already there */ } }
db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS users_mastodon ON users(mastodon_id) WHERE mastodon_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS sounds (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  file TEXT NOT NULL,
  duration REAL,
  license TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stats_views (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  page TEXT NOT NULL,
  device TEXT NOT NULL,
  country TEXT,
  lang TEXT,
  ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS stats_day ON stats_views(day);
CREATE TABLE IF NOT EXISTS views (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  ms INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE TABLE IF NOT EXISTS oauth_apps (
  instance TEXT NOT NULL,
  redirect TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_secret TEXT NOT NULL,
  PRIMARY KEY (instance, redirect)
);
`);

const q = (sql) => db.prepare(sql);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, q, get, all, run, tx, DATA_DIR };
