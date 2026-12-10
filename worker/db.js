// Database for the Kring Durable Object (SQLite, stored in the EU jurisdiction).
// get/all/run/tx work like the Node version, so the app code stays the same.
export const SCHEMA = `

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
  last_seen INTEGER,
  banner TEXT,
  is_ai INTEGER NOT NULL DEFAULT 0,
  song TEXT,
  mastodon_id TEXT,
  chrono_feed INTEGER NOT NULL DEFAULT 0,
  recovery_email TEXT,
  phone TEXT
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
  music TEXT,
  ai_generated INTEGER NOT NULL DEFAULT 0,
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

CREATE TABLE IF NOT EXISTS temp_kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  exp INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS story_answers (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS slider_votes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS countdown_reminders (
  post_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id INTEGER,
  title TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS interactions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER,
  author_id INTEGER,
  kind TEXT NOT NULL,           -- open, profile, share, sound
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS interactions_user ON interactions(user_id, created_at);
CREATE TABLE IF NOT EXISTS hashtags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, tag)
);
CREATE INDEX IF NOT EXISTS hashtags_tag ON hashtags(tag, created_at);
CREATE TABLE IF NOT EXISTS tag_follows (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, tag)
);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_members (
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  from_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  text TEXT NOT NULL,
  post_id INTEGER,
  system INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_messages_chat ON chat_messages(chat_id, id);
CREATE TABLE IF NOT EXISTS featured (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  rank INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, day)
);
CREATE TABLE IF NOT EXISTS algo_reports (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS content_index (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  category TEXT,               -- one of the algorithm's categories
  topics TEXT NOT NULL,        -- JSON list of specific topics, most specific first (e.g. ["piano","classical music"])
  description TEXT,            -- one short neutral sentence about what is in the post
  youth_ok INTEGER NOT NULL DEFAULT 1,
  model TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS translations (
  k TEXT PRIMARY KEY,           -- sha of text + target language
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS curated (
  source TEXT PRIMARY KEY,      -- e.g. commons:File:Cat Plays.webm
  post_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS backups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,           -- encrypted file in the media store (EU)
  bytes INTEGER NOT NULL,
  rows INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);
CREATE INDEX IF NOT EXISTS likes_post ON likes(post_id);
CREATE TABLE IF NOT EXISTS comment_likes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, comment_id)
);
CREATE INDEX IF NOT EXISTS comment_likes_c ON comment_likes(comment_id);
CREATE TABLE IF NOT EXISTS reposts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS reposts_post ON reposts(post_id);
CREATE INDEX IF NOT EXISTS reposts_user ON reposts(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS duos (
  id INTEGER PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS highlights (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS highlight_items (
  highlight_id INTEGER NOT NULL REFERENCES highlights(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  PRIMARY KEY (highlight_id, post_id)
);
CREATE TABLE IF NOT EXISTS story_views (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  screenshot INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS post_tags_user ON post_tags(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS poll_votes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  option INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS spotify_links (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  spotify_id TEXT, display_name TEXT,
  access_token TEXT, refresh_token TEXT, expires_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS views_post ON views(post_id);
CREATE INDEX IF NOT EXISTS follows_followee ON follows(followee_id, status);

`;

let sql = null, storage = null;
const fix = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
export function bindDb(state) {
  storage = state.storage; sql = state.storage.sql;
  for (const stmt of SCHEMA.replace(/--[^\n]*/g, '').split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) sql.exec(stmt);
  // Columns added after the first launch.
  for (const m of ['ALTER TABLE comments ADD COLUMN parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE', 'ALTER TABLE users ADD COLUMN interests_reset INTEGER', 'ALTER TABLE stats_views ADD COLUMN region TEXT', 'ALTER TABLE posts ADD COLUMN stickers TEXT', "ALTER TABLE users ADD COLUMN allow_tags TEXT NOT NULL DEFAULT 'everyone'", 'ALTER TABLE verify_requests ADD COLUMN video TEXT', 'ALTER TABLE verify_requests ADD COLUMN doc TEXT', 'ALTER TABLE verify_requests ADD COLUMN ai_check TEXT', 'ALTER TABLE posts ADD COLUMN duo_id INTEGER', 'ALTER TABLE posts ADD COLUMN view_once INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE users ADD COLUMN status TEXT', 'ALTER TABLE users ADD COLUMN totp_secret TEXT', 'ALTER TABLE users ADD COLUMN totp_on INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE sessions ADD COLUMN ua TEXT', 'ALTER TABLE users ADD COLUMN discord_id TEXT', 'ALTER TABLE posts ADD COLUMN edit TEXT', 'ALTER TABLE content_index ADD COLUMN fun INTEGER', 'ALTER TABLE views ADD COLUMN loops INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE views ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE views ADD COLUMN duration_ms INTEGER', 'ALTER TABLE users ADD COLUMN picked_interests TEXT', 'ALTER TABLE messages ADD COLUMN post_id INTEGER', 'ALTER TABLE sessions ADD COLUMN ip TEXT', 'ALTER TABLE sessions ADD COLUMN country TEXT', 'ALTER TABLE users ADD COLUMN signup_ip TEXT', 'ALTER TABLE users ADD COLUMN last_ip TEXT', 'ALTER TABLE users ADD COLUMN last_ip_at INTEGER', 'ALTER TABLE posts ADD COLUMN media_alt TEXT', 'ALTER TABLE posts ADD COLUMN credit TEXT', 'ALTER TABLE users ADD COLUMN bot_score REAL', 'ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE users ADD COLUMN invited_by INTEGER', 'ALTER TABLE verify_requests ADD COLUMN method TEXT', 'ALTER TABLE verify_requests ADD COLUMN code TEXT', 'ALTER TABLE verify_requests ADD COLUMN doc_blur TEXT', 'ALTER TABLE verify_requests ADD COLUMN doc_blurred INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE posts ADD COLUMN ai_detected REAL', 'ALTER TABLE posts ADD COLUMN political INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE users ADD COLUMN account_label TEXT', 'ALTER TABLE users ADD COLUMN hide_ai INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE users ADD COLUMN less_politics INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE verify_requests ADD COLUMN decided_by_ai INTEGER NOT NULL DEFAULT 0']) { try { sql.exec(m); } catch { /* already there */ } }
  try { sql.exec('PRAGMA foreign_keys = ON'); } catch { /* not allowed: DO enforces them already */ }
}
export const get = (q, ...a) => sql.exec(q, ...fix(a)).toArray()[0];
export const all = (q, ...a) => sql.exec(q, ...fix(a)).toArray();
export function run(q, ...a) {
  sql.exec(q, ...fix(a)).toArray();
  const r = sql.exec('SELECT changes() c, last_insert_rowid() id').one();
  return { changes: r.c, lastInsertRowid: r.id };
}
export const tx = (fn) => storage.transactionSync(fn);
export const meta = {
  get: (k) => get('SELECT v FROM meta WHERE k = ?', k)?.v ?? null,
  set: (k, v) => run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v == null ? null : String(v)),
};
// Short-lived values that must survive the object going to sleep (login states etc).
export const temp = {
  get: (k) => { const r = get('SELECT v, exp FROM temp_kv WHERE k = ?', k); if (!r || r.exp < Date.now()) return null; return JSON.parse(r.v); },
  set: (k, v, ms) => run('INSERT INTO temp_kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp', k, JSON.stringify(v), Date.now() + ms),
  del: (k) => run('DELETE FROM temp_kv WHERE k = ?', k),
  clean: () => run('DELETE FROM temp_kv WHERE exp < ?', Date.now()),
};
