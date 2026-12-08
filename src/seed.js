// One-time seeding of AI test accounts (with an AI label) from the /seed folder.
// Runs at start-up once; it also removes older AI test accounts made before (emails ending in @kring.local).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { get, all, run, DATA_DIR } = require('./db');
const media = require('./media');

const DIR = path.join(__dirname, '..', 'seed');
const DAY = 864e5;

async function seedAiUsers(log) {
  const file = path.join(DIR, 'ai-users.json');
  if (!fs.existsSync(file)) return;
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const marker = path.join(DATA_DIR, `.seeded-ai-v${cfg.version || 1}`);
  if (fs.existsSync(marker)) return;
  const tmp = (f) => { const p = media.tmpPath(path.extname(f)); fs.copyFileSync(path.join(DIR, f), p); return p; };
  // Remove earlier AI test accounts
  for (const u of all("SELECT id, avatar, banner FROM users WHERE email LIKE '%@kring.local'")) {
    for (const p of all('SELECT media, thumb FROM posts WHERE user_id = ?', u.id)) media.remove(p.media, p.thumb);
    media.remove(u.avatar, u.banner);
    run('DELETE FROM users WHERE id = ?', u.id);
  }
  // Sounds
  const soundId = {};
  for (const s of cfg.sounds || []) {
    const have = get('SELECT id FROM sounds WHERE title = ? AND artist = ?', s.title, s.artist);
    if (have) { soundId[s.title] = have.id; continue; }
    const out = await media.processSound(tmp(s.file));
    soundId[s.title] = Number(run('INSERT INTO sounds (title, artist, file, duration, license, created_at) VALUES (?, ?, ?, ?, ?, ?)', s.title, s.artist, out.file, out.duration, s.license, Date.now()).lastInsertRowid);
  }
  const ids = [], postIds = [];
  const now = Date.now();
  for (const u of cfg.users) {
    if (get('SELECT 1 x FROM users WHERE username = ?', u.username)) continue;
    const r = run(`INSERT INTO users (username, email, display_name, pass_hash, bio, birthdate, role, lang, country, is_ai, created_at, last_seen)
      VALUES (?, ?, ?, ?, ?, '2000-05-05', 'user', ?, ?, 1, ?, ?)`, u.username, u.username + '@kring.local', u.name,
      await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), u.bio, u.lang, u.country, now - 30 * DAY, now);
    const uid = Number(r.lastInsertRowid); ids.push({ uid, lang: u.lang });
    run('UPDATE users SET avatar = ?, banner = ? WHERE id = ?', await media.processAvatar(tmp(u.avatar)), u.banner ? await media.processBanner(tmp(u.banner)) : null, uid);
    for (const p of u.posts) {
      const out = await media.processPhoto(tmp(p.img));
      postIds.push({ id: Number(run(`INSERT INTO posts (user_id, kind, caption, media, width, height, country, audience, status, ai_generated, created_at) VALUES (?, 'photo', ?, ?, ?, ?, ?, 'public', 'ready', 1, ?)`,
        uid, p.caption, out.media, out.width, out.height, p.country || null, now - p.daysAgo * DAY).lastInsertRowid), uid });
    }
    if (u.moment) {
      const out = await media.processPhoto(tmp(u.moment.img));
      run(`INSERT INTO posts (user_id, kind, caption, media, width, height, audience, status, ai_generated, created_at) VALUES (?, 'moment', ?, ?, ?, ?, 'followers', 'ready', 1, ?)`, uid, u.moment.caption, out.media, out.width, out.height, now - Math.random() * 8 * 3600e3);
    }
    if (u.spin) {
      const out = await media.processVideo(tmp(u.spin.file), 90);
      const sid = soundId[u.spin.sound];
      const snd = sid ? get('SELECT * FROM sounds WHERE id = ?', sid) : null;
      if (snd) out.media = await media.addSound(out.media, snd.file, false);
      postIds.push({ id: Number(run(`INSERT INTO posts (user_id, kind, caption, media, thumb, width, height, duration, is_video, country, audience, status, music, ai_generated, created_at) VALUES (?, 'reel', ?, ?, ?, ?, ?, ?, 1, ?, 'public', 'ready', ?, 1, ?)`,
        uid, u.spin.caption, out.media, out.thumb, out.width, out.height, out.duration, u.spin.country || null, snd ? JSON.stringify({ type: 'sound', id: snd.id, title: snd.title, artist: snd.artist }) : null, now - u.spin.daysAgo * DAY).lastInsertRowid), uid });
    }
  }
  // They follow each other and the owner, like and comment on each other's posts.
  const owners = all("SELECT id FROM users WHERE role = 'owner'").map((r) => r.id);
  for (const a of ids) {
    for (const b of ids) if (a.uid !== b.uid && Math.random() < 0.8) run('INSERT OR IGNORE INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, ?, ?)', a.uid, b.uid, 'accepted', now - 20 * DAY);
    for (const o of owners) run('INSERT OR IGNORE INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, ?, ?)', a.uid, o, 'accepted', now - DAY);
    const words = cfg.comments?.[a.lang] || cfg.comments?.en || ['😍'];
    for (const p of postIds) {
      if (p.uid === a.uid) continue;
      const created = get('SELECT created_at FROM posts WHERE id = ?', p.id).created_at;
      const at = Math.min(now, created + Math.random() * 6 * 3600e3);
      if (Math.random() < 0.7) run('INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)', a.uid, p.id, at);
      if (Math.random() < 0.3) run("INSERT INTO comments (post_id, user_id, text, status, created_at) VALUES (?, ?, ?, 'visible', ?)", p.id, a.uid, words[Math.floor(Math.random() * words.length)], at + 60e3);
    }
  }
  // A warm welcome for the owner: likes, comments and new followers on their own public posts.
  const ownerPosts = all("SELECT p.id, p.user_id FROM posts p JOIN users u ON u.id = p.user_id WHERE u.role = 'owner' AND p.status = 'ready' AND p.audience = 'public' AND p.kind != 'moment' ORDER BY p.created_at DESC LIMIT 10");
  for (const a of ids) {
    run("INSERT INTO notifications (user_id, actor_id, type, read, created_at) SELECT id, ?, 'follow', 0, ? FROM users WHERE role = 'owner'", a.uid, now - Math.random() * 3600e3);
    const words = cfg.comments?.[a.lang] || cfg.comments?.en || ['😍'];
    for (const p of ownerPosts) {
      if (Math.random() < 0.8 && run('INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)', a.uid, p.id, now).changes) run("INSERT INTO notifications (user_id, actor_id, type, post_id, read, created_at) VALUES (?, ?, 'like', ?, 0, ?)", p.user_id, a.uid, p.id, now);
      if (Math.random() < 0.35) { const t = words[Math.floor(Math.random() * words.length)]; run("INSERT INTO comments (post_id, user_id, text, status, created_at) VALUES (?, ?, ?, 'visible', ?)", p.id, a.uid, t, now); run("INSERT INTO notifications (user_id, actor_id, type, post_id, text, read, created_at) VALUES (?, ?, 'comment', ?, ?, 0, ?)", p.user_id, a.uid, p.id, t, now); }
    }
  }
  fs.writeFileSync(marker, new Date().toISOString());
  log(`AI test users ready: ${ids.length} accounts, ${postIds.length} posts`);
}

module.exports = { seedAiUsers };
