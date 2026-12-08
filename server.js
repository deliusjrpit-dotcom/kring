// Kring server – a self-hosted, European social app for photos, reels and moments.
'use strict';
// Load settings from .env (when not started via Docker).
(() => {
  const f = require('node:path').join(__dirname, '.env');
  if (!require('node:fs').existsSync(f)) return;
  for (const line of require('node:fs').readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();
const express = require('express');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { db, get, all, run, tx, DATA_DIR } = require('./src/db');
const media = require('./src/media');
const guard = require('./src/moderation');
const team = require('./src/aiteam');
const algo = require('./src/algo');

const PORT = Number(process.env.PORT || 3000);
const OWNER_EMAIL = (process.env.OWNER_EMAIL || '').toLowerCase();
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || '';
const APP_URL = process.env.APP_URL || '';
const MIN_AGE = 16;
const DAY = 864e5;
const PERMANENT = 8e15;
const SECRET = (() => {
  const f = path.join(DATA_DIR, 'secret.key');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(f, 'utf8').trim();
})();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback, linklocal, uniquelocal');

// ---------- helpers ----------
const now = () => Date.now();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const isMod = (u) => u && (u.role === 'mod' || u.role === 'owner');
const isOwner = (u) => u && u.role === 'owner';
const isBanned = (u) => u && u.banned_until && u.banned_until > now();
const ageOf = (birth) => {
  const b = new Date(birth + 'T00:00:00Z'); if (isNaN(b)) return -1;
  const n = new Date(); let a = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) a--;
  return a;
};
const fail = (res, status, error, extra) => res.status(status).json({ error, ...extra });
const mediaUrl = (n) => (n ? '/media/' + n : null);
const hasPlus = (u) => !!(u && u.plus_until && u.plus_until > now());
const parseMusic = (j) => { try { return j ? JSON.parse(j) : null; } catch { return null; } };

const COUNTRIES = JSON.parse(fs.readFileSync(require.resolve('flag-icons/country.json'), 'utf8'))
  .filter((c) => c.iso).map((c) => ({ code: c.code, name: c.name, continent: c.continent }));
const COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.code));
const LANGS = ['en', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'pl', 'tr', 'ar', 'uk', 'id'];

// Simple in-memory rate limiter
const buckets = new Map();
function limited(key, max, windowMs) {
  const t = now(), arr = (buckets.get(key) || []).filter((x) => t - x < windowMs);
  arr.push(t); buckets.set(key, arr);
  return arr.length > max;
}
setInterval(() => { const t = now(); for (const [k, v] of buckets) if (!v.some((x) => t - x < 3600e3)) buckets.delete(k); }, 600e3).unref();

// ---------- security headers ----------
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; frame-src https://open.spotify.com; img-src 'self' data: blob: https://i.scdn.co https://image-cdn-ak.spotifycdn.com https://image-cdn-fa.spotifycdn.com; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=(self), encrypted-media=(self "https://open.spotify.com"), autoplay=(self "https://open.spotify.com")',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  next();
});
app.use('/api', express.json({ limit: '200kb' }));

// CSRF: every state-changing API call must carry our custom header (browsers block it cross-site).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('x-kring') !== '1') return fail(res, 403, 'csrf');
  next();
});

// ---------- sessions ----------
function cookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', sha(token), userId, now(), now() + 60 * DAY);
  const secure = req.secure ? '; Secure' : '';
  res.set('Set-Cookie', `kring_sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 86400}${secure}`);
}
function clearSession(req, res) {
  const t = cookie(req, 'kring_sid');
  if (t) run('DELETE FROM sessions WHERE token_hash = ?', sha(t));
  res.set('Set-Cookie', 'kring_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}
const seenCache = new Map();
app.use((req, res, next) => {
  const t = cookie(req, 'kring_sid');
  if (t) {
    const s = get('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', sha(t));
    if (s && s.expires_at > now()) {
      req.user = get('SELECT * FROM users WHERE id = ?', s.user_id);
      if (req.user && (!seenCache.get(req.user.id) || now() - seenCache.get(req.user.id) > 300e3)) {
        seenCache.set(req.user.id, now());
        run('UPDATE users SET last_seen = ? WHERE id = ?', now(), req.user.id);
      }
    }
  }
  next();
});
const auth = (req, res, next) => (req.user ? next() : fail(res, 401, 'login_required'));
const modOnly = (req, res, next) => (isMod(req.user) ? next() : fail(res, 403, 'forbidden'));
const ownerOnly = (req, res, next) => (isOwner(req.user) ? next() : fail(res, 403, 'forbidden'));
// Banned users may only see their ban, appeal, export or delete their data.
const BAN_ALLOWED = [/^\/api\/me$/, /^\/api\/logout$/, /^\/api\/appeals/, /^\/api\/me\/export$/, /^\/api\/config$/, /^\/api\/me\/consent$/];
app.use('/api', (req, res, next) => {
  if (isBanned(req.user) && !BAN_ALLOWED.some((r) => r.test(req.baseUrl + req.path))) return fail(res, 403, 'banned');
  next();
});

// ---------- relationships & visibility ----------
const blockedEither = (a, b) => !!get('SELECT 1 x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)', a, b, b, a);
const follows = (a, b) => !!get("SELECT 1 x FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'accepted'", a, b);
const followState = (a, b) => get('SELECT status FROM follows WHERE follower_id = ? AND followee_id = ?', a, b)?.status || null;

function canSee(viewer, p, author, { modBypass = false } = {}) {
  if (!viewer || !p) return false;
  if (modBypass && isMod(viewer)) return true;
  if (p.user_id === viewer.id) return true;
  if (p.status !== 'ready') return false;
  author = author || get('SELECT id, private, banned_until FROM users WHERE id = ?', p.user_id);
  if (!author || isBanned(author)) return false;
  if (blockedEither(viewer.id, p.user_id)) return false;
  if (p.kind === 'moment' && now() - p.created_at > DAY) return false;
  switch (p.audience) {
    case 'album': return !!get('SELECT 1 x FROM album_members WHERE album_id = ? AND user_id = ?', p.album_id, viewer.id);
    case 'circle': return !!get('SELECT 1 x FROM circle_members WHERE circle_id = ? AND user_id = ?', p.circle_id, viewer.id);
    case 'followers': return follows(viewer.id, p.user_id);
    default: return !author.private || follows(viewer.id, p.user_id);
  }
}
const isLocked = (viewer, p) => !!(p.unlock_at && p.unlock_at > now() && p.user_id !== viewer.id);

function userOut(u) {
  if (!u) return null;
  return { id: u.id, username: u.username, displayName: u.display_name, avatar: mediaUrl(u.avatar), verified: !!u.verified, verifiedLabel: u.verified_label || null, plus: hasPlus(u), ai: !!u.is_ai, role: u.role === 'user' ? undefined : u.role };
}

function postOut(viewer, p, author) {
  author = author || get('SELECT * FROM users WHERE id = ?', p.user_id);
  const locked = isLocked(viewer, p);
  const o = {
    id: p.id, kind: p.kind, caption: locked ? '' : p.caption, isVideo: !!p.is_video,
    media: locked ? null : mediaUrl(p.media), thumb: locked ? null : mediaUrl(p.thumb),
    width: p.width, height: p.height, duration: p.duration, country: p.country,
    audience: p.audience, unlockAt: p.unlock_at, locked, status: p.status, createdAt: p.created_at,
    music: locked ? null : parseMusic(p.music), aiGenerated: !!p.ai_generated,
    mine: p.user_id === viewer.id, user: userOut(author), follow: p.user_id === viewer.id ? null : followState(viewer.id, p.user_id),
    likes: get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n,
    liked: !!get('SELECT 1 x FROM likes WHERE post_id = ? AND user_id = ?', p.id, viewer.id),
    saved: !!get('SELECT 1 x FROM saves WHERE post_id = ? AND user_id = ?', p.id, viewer.id),
    comments: get("SELECT COUNT(*) n FROM comments WHERE post_id = ? AND status = 'visible'", p.id).n,
  };
  if (p.audience === 'circle' && p.circle_id && o.mine) o.circle = get('SELECT name FROM circles WHERE id = ?', p.circle_id)?.name;
  if (p.album_id) { const a = get('SELECT id, title FROM albums WHERE id = ?', p.album_id); if (a) o.album = a; }
  return o;
}

function notify(userId, actorId, type, postId, text) {
  if (!userId || userId === actorId) return;
  if (actorId && blockedEither(userId, actorId)) return;
  run('INSERT INTO notifications (user_id, actor_id, type, post_id, text, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', userId, actorId || null, type, postId || null, text || null, now());
}

function modLog(actor, action, target, details) {
  run('INSERT INTO mod_log (actor_id, actor_name, action, target, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    actor?.id || null, actor ? '@' + actor.username : 'system', action, target || null, details ? String(details).slice(0, 1000) : null, now());
}

// ---------- anti-bot proof of work (no Google, no tracking) ----------
const usedSalts = new Map();
function makeChallenge() {
  const salt = crypto.randomBytes(12).toString('hex') + '.' + now();
  return { salt, bits: 18, sig: crypto.createHmac('sha256', SECRET).update(salt).digest('hex') };
}
function checkChallenge(c) {
  if (!c || typeof c.salt !== 'string' || typeof c.sig !== 'string') return false;
  const exp = crypto.createHmac('sha256', SECRET).update(c.salt).digest('hex');
  if (exp.length !== c.sig.length || !crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(c.sig))) return false;
  const ts = Number(c.salt.split('.')[1]);
  if (!(now() - ts < 15 * 60e3) || usedSalts.has(c.salt)) return false;
  const h = crypto.createHash('sha256').update(c.salt + ':' + String(c.nonce)).digest();
  const ok = h[0] === 0 && h[1] === 0 && (h[2] >> 6) === 0; // 18 leading zero bits
  if (ok) usedSalts.set(c.salt, ts);
  return ok;
}
setInterval(() => { for (const [s, t] of usedSalts) if (now() - t > 20 * 60e3) usedSalts.delete(s); }, 300e3).unref();

// ---------- config & auth ----------
app.get('/api/config', (req, res) => {
  res.json({ contactEmail: CONTACT_EMAIL, minAge: MIN_AGE, langs: LANGS, hasUsers: !!get('SELECT id FROM users LIMIT 1'), countries: COUNTRIES });
});
app.get('/api/challenge', (req, res) => res.json(makeChallenge()));

app.post('/api/signup', async (req, res) => {
  if (limited('signup:' + req.ip, 5, 3600e3)) return fail(res, 429, 'too_many');
  const b = req.body || {};
  const username = clean(b.username, 30).toLowerCase();
  const email = clean(b.email, 200).toLowerCase();
  const displayName = clean(b.displayName, 50) || username;
  const birthdate = clean(b.birthdate, 10);
  if (!/^[a-z0-9._]{3,30}$/.test(username) || /^[._]|[._]$|\.\./.test(username)) return fail(res, 400, 'bad_username');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(res, 400, 'bad_email');
  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) return fail(res, 400, 'bad_password');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || ageOf(birthdate) < 0 || ageOf(birthdate) > 120) return fail(res, 400, 'bad_birthdate');
  if (ageOf(birthdate) < MIN_AGE) return fail(res, 400, 'too_young');
  if (!b.acceptTerms) return fail(res, 400, 'accept_terms');
  if (!checkChallenge(b.pow)) return fail(res, 400, 'bot_check');
  if (get('SELECT 1 x FROM banned_emails WHERE email = ?', email)) return fail(res, 403, 'email_banned');
  if (get('SELECT 1 x FROM users WHERE username = ?', username)) return fail(res, 409, 'username_taken');
  if (get('SELECT 1 x FROM users WHERE email = ?', email)) return fail(res, 409, 'email_taken');
  // Names are short, so be stricter: "review" already counts as not allowed. Split dots/underscores so joined words are seen.
  const nameCheck = await guard.checkText(`${username.replace(/[._]+/g, ' ')}. ${displayName}`);
  if (nameCheck.verdict !== 'ok') return fail(res, 400, 'name_not_allowed');
  const hasOwner = !!get("SELECT 1 x FROM users WHERE role = 'owner'");
  const role = !hasOwner && (!OWNER_EMAIL || OWNER_EMAIL === email) ? 'owner' : 'user';
  const lang = LANGS.includes(b.lang) ? b.lang : 'en';
  const country = COUNTRY_CODES.has(String(b.country || '').toLowerCase()) ? String(b.country).toLowerCase() : null;
  const hash = await bcrypt.hash(b.password, 11);
  const r = run(`INSERT INTO users (username, email, display_name, pass_hash, birthdate, role, lang, country, consent_analytics, consent_ads, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, username, email, displayName, hash, birthdate, role, lang, country,
    b.consent?.analytics ? 1 : 0, b.consent?.ads && ageOf(birthdate) >= 18 ? 1 : 0, now());
  const id = Number(r.lastInsertRowid);
  if (role === 'owner') { run("UPDATE users SET verified = 1, verified_label = 'Founder' WHERE id = ?", id); modLog({ id, username }, 'became owner', '@' + username, 'first account'); }
  setSession(req, res, id);
  res.json({ ok: true });
});

app.post('/api/login', async (req, res) => {
  const b = req.body || {};
  const key = 'login:' + req.ip;
  if (limited(key, 10, 15 * 60e3)) return fail(res, 429, 'too_many');
  const id = clean(b.login, 200).toLowerCase();
  const u = get('SELECT * FROM users WHERE username = ? OR email = ?', id.replace(/^@/, ''), id);
  if (!u || typeof b.password !== 'string' || !(await bcrypt.compare(b.password, u.pass_hash))) return fail(res, 401, 'wrong_login');
  setSession(req, res, u.id);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { clearSession(req, res); res.json({ ok: true }); });
app.post('/api/reset', async (req, res) => {
  const b = req.body || {};
  const r = get('SELECT * FROM reset_tokens WHERE token_hash = ?', sha(String(b.token || '')));
  if (!r || r.expires_at < now()) return fail(res, 400, 'reset_invalid');
  if (typeof b.password !== 'string' || b.password.length < 8) return fail(res, 400, 'bad_password');
  run('UPDATE users SET pass_hash = ? WHERE id = ?', await bcrypt.hash(b.password, 11), r.user_id);
  run('DELETE FROM reset_tokens WHERE user_id = ?', r.user_id);
  run('DELETE FROM sessions WHERE user_id = ?', r.user_id);
  setSession(req, res, r.user_id);
  res.json({ ok: true });
});

// ---------- me ----------
app.get('/api/me', (req, res) => {
  const u = req.user;
  if (!u) return res.json({ user: null });
  const out = {
    ...userOut(u), email: u.email, bio: u.bio, banner: mediaUrl(u.banner), song: parseMusic(u.song), chronoFeed: !!u.chrono_feed, mastodon: !!u.mastodon_id, private: !!u.private, role: u.role, lang: u.lang, country: u.country,
    adult: ageOf(u.birthdate) >= 18, followingCount: get("SELECT COUNT(*) n FROM follows WHERE follower_id = ? AND status = 'accepted'", u.id).n, consent: { analytics: !!u.consent_analytics, ads: !!u.consent_ads }, plusUntil: u.plus_until,
    banned: isBanned(u) ? { until: u.banned_until, permanent: u.banned_until >= PERMANENT, reason: u.ban_reason } : null,
  };
  res.json({ user: out });
});
app.patch('/api/me', auth, async (req, res) => {
  const b = req.body || {}, u = req.user;
  const displayName = b.displayName !== undefined ? clean(b.displayName, 50) || u.username : u.display_name;
  const bio = b.bio !== undefined ? clean(b.bio, 160) : u.bio;
  if (b.bio !== undefined || b.displayName !== undefined) {
    const c = await guard.checkText(displayName + '\n' + bio);
    if (c.verdict === 'block') return fail(res, 400, 'text_not_allowed');
  }
  let username = u.username;
  if (b.username !== undefined && clean(b.username, 30).toLowerCase() !== u.username) {
    username = clean(b.username, 30).toLowerCase();
    if (!/^[a-z0-9._]{3,30}$/.test(username) || /^[._]|[._]$|\.\./.test(username)) return fail(res, 400, 'bad_username');
    if (get('SELECT 1 x FROM users WHERE username = ? AND id != ?', username, u.id)) return fail(res, 409, 'username_taken');
    if (u.verified) return fail(res, 400, 'verified_cannot_rename');
  }
  const priv = b.private !== undefined ? (b.private ? 1 : 0) : u.private;
  const lang = LANGS.includes(b.lang) ? b.lang : u.lang;
  const country = b.country !== undefined ? (COUNTRY_CODES.has(String(b.country).toLowerCase()) ? String(b.country).toLowerCase() : null) : u.country;
  const chrono = b.chronoFeed !== undefined ? (b.chronoFeed ? 1 : 0) : u.chrono_feed;
  let song = u.song;
  if (b.song !== undefined) song = b.song ? JSON.stringify(cleanMusic(b.song)) : null;
  if (b.song && !cleanMusic(b.song)) return fail(res, 400, 'bad_music');
  run('UPDATE users SET display_name = ?, bio = ?, username = ?, private = ?, lang = ?, country = ?, chrono_feed = ?, song = ? WHERE id = ?', displayName, bio, username, priv, lang, country, chrono, song, u.id);
  if (u.private && !priv) run("UPDATE follows SET status = 'accepted' WHERE followee_id = ? AND status = 'pending'", u.id);
  res.json({ ok: true });
});
app.post('/api/me/consent', auth, (req, res) => {
  const b = req.body || {};
  const adult = ageOf(req.user.birthdate) >= 18;
  run('UPDATE users SET consent_analytics = ?, consent_ads = ? WHERE id = ?', b.analytics ? 1 : 0, b.ads && adult ? 1 : 0, req.user.id);
  res.json({ ok: true });
});
app.post('/api/me/password', auth, async (req, res) => {
  const b = req.body || {};
  if (!(await bcrypt.compare(String(b.current || ''), req.user.pass_hash))) return fail(res, 401, 'wrong_password');
  if (typeof b.password !== 'string' || b.password.length < 8) return fail(res, 400, 'bad_password');
  run('UPDATE users SET pass_hash = ? WHERE id = ?', await bcrypt.hash(b.password, 11), req.user.id);
  run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
  setSession(req, res, req.user.id);
  res.json({ ok: true });
});
app.get('/api/me/export', auth, (req, res) => {
  const id = req.user.id;
  const { pass_hash, ...user } = req.user;
  const data = {
    exported_at: new Date().toISOString(), user,
    posts: all('SELECT id, kind, caption, media, thumb, country, audience, unlock_at, status, created_at FROM posts WHERE user_id = ?', id)
      .map((p) => ({ ...p, media_url: APP_URL + mediaUrl(p.media), thumb_url: p.thumb ? APP_URL + mediaUrl(p.thumb) : null })),
    comments: all('SELECT id, post_id, text, created_at FROM comments WHERE user_id = ?', id),
    likes: all('SELECT post_id, created_at FROM likes WHERE user_id = ?', id),
    following: all('SELECT u.username, f.status, f.created_at FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ?', id),
    followers: all('SELECT u.username, f.status, f.created_at FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ?', id),
    messages: all('SELECT m.id, a.username AS "from", b.username AS "to", m.text, m.created_at FROM messages m JOIN users a ON a.id = m.from_id JOIN users b ON b.id = m.to_id WHERE m.from_id = ? OR m.to_id = ?', id, id),
    circles: all('SELECT id, name, created_at FROM circles WHERE owner_id = ?', id),
    reports_made: all('SELECT target_type, target_id, reason, status, created_at FROM reports WHERE reporter_id = ?', id),
    warnings: all('SELECT reason, created_at FROM warnings WHERE user_id = ?', id),
    appeals: all('SELECT target_type, text, status, decision, created_at FROM appeals WHERE user_id = ?', id),
  };
  res.set('Content-Disposition', 'attachment; filename="kring-data.json"');
  res.json(data);
});
app.delete('/api/me', auth, async (req, res) => {
  if (!(await bcrypt.compare(String(req.body?.password || ''), req.user.pass_hash))) return fail(res, 401, 'wrong_password');
  if (isOwner(req.user) && get("SELECT COUNT(*) n FROM users WHERE role = 'owner'").n <= 1) return fail(res, 400, 'owner_cannot_delete');
  deleteUser(req.user.id);
  clearSession(req, res);
  res.json({ ok: true });
});
function deleteUser(id) {
  const files = all('SELECT media, thumb FROM posts WHERE user_id = ?', id);
  const u = get('SELECT avatar, banner FROM users WHERE id = ?', id);
  run('DELETE FROM users WHERE id = ?', id);
  for (const f of files) media.remove(f.media, f.thumb);
  if (u) media.remove(u.avatar, u.banner);
}

// ---------- uploads ----------
const upload = multer({
  dest: media.TMP,
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 300) * 1024 * 1024, files: 1, fields: 20 },
  fileFilter: (req, file, cb) => cb(null, /^(image|video)\//.test(file.mimetype)),
});
const withUpload = (mw) => (req, res, next) => mw(req, res, (err) => {
  if (err) return fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'file_too_big' : 'upload_failed');
  next();
});
app.post('/api/me/avatar', auth, withUpload(upload.single('file')), async (req, res) => {
  if (!req.file) return fail(res, 400, 'no_file');
  try {
    const name = await media.processAvatar(req.file.path);
    const c = await guard.checkImageFiles([media.mediaPath(name)]);
    // Profile pictures are seen everywhere, so anything the AI is unsure about is refused too.
    if (c.verdict !== 'ok') { media.remove(name); team.log('guardian', 'refused profile photo', '@' + req.user.username, c.note); return fail(res, 400, 'image_not_allowed'); }
    const old = req.user.avatar;
    run('UPDATE users SET avatar = ? WHERE id = ?', name, req.user.id);
    media.remove(old);
    res.json({ avatar: mediaUrl(name) });
  } catch { fail(res, 400, 'bad_image'); } finally { fs.rmSync(req.file.path, { force: true }); }
});

app.post('/api/me/banner', auth, withUpload(upload.single('file')), async (req, res) => {
  if (!req.file) return fail(res, 400, 'no_file');
  try {
    const name = await media.processBanner(req.file.path);
    const c = await guard.checkImageFiles([media.mediaPath(name)]);
    if (c.verdict !== 'ok') { media.remove(name); team.log('guardian', 'refused banner', '@' + req.user.username, c.note); return fail(res, 400, 'image_not_allowed'); }
    const old = req.user.banner;
    run('UPDATE users SET banner = ? WHERE id = ?', name, req.user.id);
    media.remove(old);
    res.json({ banner: mediaUrl(name) });
  } catch { fail(res, 400, 'bad_image'); } finally { fs.rmSync(req.file.path, { force: true }); }
});
app.delete('/api/me/banner', auth, (req, res) => {
  media.remove(req.user.banner);
  run('UPDATE users SET banner = NULL WHERE id = ?', req.user.id);
  res.json({ ok: true });
});

// After Guardian: publish, hide, or publish + send to AI Judge.
async function applyGuardian(postId, verdicts) {
  const worst = verdicts.reduce((a, v) => (rank(v.verdict) > rank(a.verdict) ? v : a), { verdict: 'ok', note: '' });
  const p = get('SELECT * FROM posts WHERE id = ?', postId);
  if (!p) return;
  if (worst.verdict === 'block') {
    run("UPDATE posts SET status = 'hidden', ai_note = ? WHERE id = ?", worst.note, postId);
    const r = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at)
      VALUES ('post', ?, ?, 'ai', 'guardian', 'Hidden automatically by AI Guardian', ?, 'open', ?)`, postId, p.user_id, worst.note, now());
    team.log('guardian', 'hid post', 'post #' + postId, worst.note);
    notify(p.user_id, null, 'removed', postId, 'guardian');
    queueReport(Number(r.lastInsertRowid));
  } else {
    run("UPDATE posts SET status = 'ready', ai_note = ? WHERE id = ?", worst.verdict === 'ok' ? null : worst.note, postId);
    if (worst.verdict === 'review') {
      const r = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at)
        VALUES ('post', ?, ?, 'ai', 'guardian', 'Flagged by AI Guardian for a second look', ?, 'open', ?)`, postId, p.user_id, worst.note, now());
      queueReport(Number(r.lastInsertRowid));
    }
    if (p.kind !== 'moment' && p.audience === 'public' && !p.album_id) notifyMentions(p);
  }
}
const rank = (v) => ({ ok: 0, review: 1, block: 2 }[v] || 0);
function notifyMentions(p) {
  const names = [...new Set((p.caption.match(/@([a-z0-9._]{3,30})/gi) || []).map((m) => m.slice(1).toLowerCase()))].slice(0, 10);
  for (const n of names) { const u = get('SELECT id FROM users WHERE username = ?', n); if (u) notify(u.id, p.user_id, 'mention', p.id); }
}

app.post('/api/posts', auth, withUpload(upload.single('file')), async (req, res) => {
  const f = req.file;
  const cleanup = () => f && fs.rmSync(f.path, { force: true });
  if (!f) return fail(res, 400, 'no_file');
  if (limited('post:' + req.user.id, 30, 3600e3)) { cleanup(); return fail(res, 429, 'too_many'); }
  if (team.shieldCheck(req.user.id, 'post')) { cleanup(); return fail(res, 403, 'banned'); }
  const b = req.body || {};
  const isVideo = /^video\//.test(f.mimetype);
  const kind = b.kind === 'moment' ? 'moment' : isVideo ? 'reel' : 'photo';
  const caption = clean(b.caption, 2200);
  let audience = ['public', 'followers', 'circle', 'album'].includes(b.audience) ? b.audience : 'public';
  let circleId = null, albumId = null;
  if (audience === 'circle') {
    const c = get('SELECT id FROM circles WHERE id = ? AND owner_id = ?', Number(b.circleId), req.user.id);
    if (!c) { cleanup(); return fail(res, 400, 'bad_circle'); }
    circleId = c.id;
  }
  if (audience === 'album') {
    const a = get('SELECT a.id FROM albums a JOIN album_members m ON m.album_id = a.id WHERE a.id = ? AND m.user_id = ?', Number(b.albumId), req.user.id);
    if (!a) { cleanup(); return fail(res, 400, 'bad_album'); }
    albumId = a.id;
  }
  const country = COUNTRY_CODES.has(String(b.country || '').toLowerCase()) ? String(b.country).toLowerCase() : null;
  let unlockAt = Number(b.unlockAt) || null;
  if (unlockAt && (unlockAt < now() + 60e3 || unlockAt > now() + 10 * 365 * DAY)) unlockAt = null;
  if (kind === 'moment') unlockAt = null;

  const capCheck = caption ? await guard.checkText(caption) : { verdict: 'ok' };
  if (capCheck.verdict === 'block') { cleanup(); return fail(res, 400, 'text_not_allowed'); }
  let music = null;
  try { music = b.music ? cleanMusic(JSON.parse(b.music)) : null; } catch { music = null; }
  const sound = music && music.type === 'sound' ? get('SELECT * FROM sounds WHERE id = ?', music.id) : null;
  if (music && music.type === 'sound' && (!sound || !isVideo)) music = null;
  const keepOriginal = b.keepOriginal === '1';
  const aiGenerated = b.aiGenerated === '1' || req.user.is_ai ? 1 : 0;

  const r = run(`INSERT INTO posts (user_id, kind, caption, is_video, country, audience, circle_id, album_id, unlock_at, status, music, ai_generated, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?, ?, ?)`, req.user.id, kind, caption, isVideo ? 1 : 0, country, audience, circleId, albumId, unlockAt, music ? JSON.stringify(music) : null, aiGenerated, now());
  const postId = Number(r.lastInsertRowid);

  if (!isVideo) {
    try {
      const out = await media.processPhoto(f.path);
      run('UPDATE posts SET media = ?, width = ?, height = ? WHERE id = ?', out.media, out.width, out.height, postId);
      const img = await guard.checkImageFiles([media.mediaPath(out.media)]);
      await applyGuardian(postId, [img, capCheck]);
      res.json({ post: postOut(req.user, get('SELECT * FROM posts WHERE id = ?', postId), req.user) });
    } catch (e) {
      run('DELETE FROM posts WHERE id = ?', postId);
      fail(res, 400, 'bad_image');
    } finally { cleanup(); }
    return;
  }
  // Video: answer right away, process in the background.
  res.json({ post: postOut(req.user, get('SELECT * FROM posts WHERE id = ?', postId), req.user) });
  const maxSec = hasPlus(req.user) ? 180 : 90;
  media.enqueue(async () => {
    const out = await media.processVideo(f.path, maxSec);
    if (sound) out.media = await media.addSound(out.media, sound.file, keepOriginal);
    run('UPDATE posts SET media = ?, thumb = ?, width = ?, height = ?, duration = ? WHERE id = ?', out.media, out.thumb, out.width, out.height, out.duration, postId);
    const frames = await media.frames(media.mediaPath(out.media), 4);
    const img = await guard.checkImageFiles(frames);
    for (const fr of frames) fs.rmSync(fr, { force: true });
    await applyGuardian(postId, [img, capCheck]);
  }).catch(() => {
    run("UPDATE posts SET status = 'failed' WHERE id = ?", postId);
    notify(req.user.id, null, 'failed', postId);
  }).finally(cleanup);
});

app.delete('/api/posts/:id', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p) return fail(res, 404, 'not_found');
  if (p.user_id !== req.user.id && !isMod(req.user)) return fail(res, 403, 'forbidden');
  run('DELETE FROM posts WHERE id = ?', p.id);
  media.remove(p.media, p.thumb);
  if (p.user_id !== req.user.id) modLog(req.user, 'deleted post', 'post #' + p.id, p.caption.slice(0, 100));
  res.json({ ok: true });
});

// ---------- feeds ----------
const PAGE = 12;
// Keep one ranked order per user for a few minutes, so scrolling further never repeats or skips posts.
const rankCache = new Map();
function cachedRank(key, fresh, build) {
  const c = rankCache.get(key);
  if (!fresh && c && now() - c.at < 5 * 60e3) return c.list;
  const list = build(); rankCache.set(key, { at: now(), list });
  if (rankCache.size > 5000) rankCache.delete(rankCache.keys().next().value);
  return list;
}
function visiblePage(viewer, rows, limit) {
  const out = [];
  for (const p of rows) {
    if (out.length >= limit) break;
    const author = get('SELECT * FROM users WHERE id = ?', p.user_id);
    if (canSee(viewer, p, author)) out.push(postOut(viewer, p, author));
  }
  return out;
}
app.get('/api/feed', auth, (req, res) => {
  const me = req.user.id;
  if (req.user.chrono_feed) {
    const before = Number(String(req.query.before || '').replace(/^b/, '')) || now() + 1;
    const rows = all(`SELECT * FROM posts WHERE kind IN ('photo','reel') AND audience != 'album' AND (status = 'ready' OR user_id = ?) AND created_at < ?
      AND (user_id = ? OR user_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted'))
      ORDER BY created_at DESC LIMIT 300`, me, before, me, me);
    const posts = visiblePage(req.user, rows, PAGE);
    return res.json({ posts, ads: pickAds(req.user, 'feed', Math.floor(posts.length / 5)), next: posts.length === PAGE ? 'b' + posts[posts.length - 1].createdAt : null });
  }
  // Ranked feed: people you follow first (ranked by the algorithm), then suggestions mixed in.
  const offset = Math.max(0, Number(String(req.query.before || '').replace(/^o/, '')) || 0);
  const followed = all(`SELECT * FROM posts WHERE kind IN ('photo','reel') AND audience != 'album' AND (status = 'ready' OR user_id = ?) AND created_at > ?
    AND (user_id = ? OR user_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted')) ORDER BY created_at DESC LIMIT 400`, me, now() - 21 * DAY, me, me)
    .filter((p) => canSee(req.user, p));
  const suggested = all(`SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id WHERE p.kind IN ('photo','reel') AND p.status = 'ready' AND p.audience = 'public' AND u.private = 0
    AND p.user_id != ? AND p.user_id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?) AND p.created_at > ? ORDER BY p.created_at DESC LIMIT 200`, me, me, now() - 14 * DAY)
    .filter((p) => canSee(req.user, p) && !isLocked(req.user, p));
  const merged = cachedRank('feed:' + me, offset === 0, () => {
    const a = algo.rank(me, followed, { followingFeed: true }), sg = algo.rank(me, suggested);
    const m = []; let si = 0;
    a.forEach((p, k) => { m.push(p); if ((k + 1) % 4 === 0 && sg[si]) m.push({ ...sg[si++], _suggested: true }); });
    while (si < sg.length) m.push({ ...sg[si++], _suggested: true });
    return m;
  });
  const slice = merged.slice(offset, offset + PAGE);
  const posts = slice.map((p) => ({ ...postOut(req.user, p), suggested: !!p._suggested }));
  res.json({ posts, ads: pickAds(req.user, 'feed', Math.floor(posts.length / 5)), next: offset + PAGE < merged.length ? 'o' + (offset + PAGE) : null });
});
function score(p) {
  const likes = get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n;
  const comments = get('SELECT COUNT(*) n FROM comments WHERE post_id = ?', p.id).n;
  const hours = (now() - p.created_at) / 3600e3;
  return (1 + likes + comments * 2) / Math.pow(hours + 2, 1.3);
}
app.get('/api/explore', auth, (req, res) => {
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const rows = all(`SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id WHERE p.kind IN ('photo','reel') AND p.status = 'ready'
    AND p.audience = 'public' AND u.private = 0 AND p.user_id != ? AND p.created_at > ? ORDER BY p.created_at DESC LIMIT 600`, req.user.id, now() - 60 * DAY);
  const ranked = cachedRank('explore:' + req.user.id, offset === 0, () => algo.rank(req.user.id, rows.filter((p) => canSee(req.user, p) && !isLocked(req.user, p))));
  const slice = ranked.slice(offset, offset + 30);
  res.json({ posts: slice.map((p) => postOut(req.user, p)), next: offset + 30 < ranked.length ? offset + 30 : null });
});
app.get('/api/reels', auth, (req, res) => {
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const tab = req.query.tab === 'following' ? 'following' : 'foryou';
  const me = req.user.id;
  const rows = tab === 'following'
    ? all(`SELECT * FROM posts WHERE kind = 'reel' AND status = 'ready' AND audience != 'album' AND user_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted') ORDER BY created_at DESC LIMIT 400`, me)
    : all(`SELECT * FROM posts WHERE kind = 'reel' AND status = 'ready' AND audience != 'album' AND created_at > ? ORDER BY created_at DESC LIMIT 600`, now() - 90 * DAY);
  let list = rows.filter((p) => canSee(req.user, p) && !isLocked(req.user, p));
  if (!req.user.chrono_feed) { const base = list; list = [...cachedRank(`spins:${tab}:${me}`, offset === 0, () => algo.rank(me, base, { followingFeed: tab === 'following' }))]; }
  if (req.query.start) { const s = Number(req.query.start); const i = list.findIndex((p) => p.id === s); if (i > 0) list.unshift(list.splice(i, 1)[0]); }
  const slice = list.slice(offset, offset + 8);
  res.json({ reels: slice.map((p) => postOut(req.user, p)), ads: pickAds(req.user, 'reels', slice.length >= 6 ? 1 : 0), next: offset + 8 < list.length ? offset + 8 : null });
});
app.get('/api/moments', auth, (req, res) => {
  const me = req.user.id;
  const rows = all(`SELECT * FROM posts WHERE kind = 'moment' AND (status = 'ready' OR user_id = ?) AND created_at > ?
    AND (user_id = ? OR user_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted')) ORDER BY created_at ASC`, me, now() - DAY, me, me);
  const by = new Map();
  for (const p of rows) {
    const author = get('SELECT * FROM users WHERE id = ?', p.user_id);
    if (!canSee(req.user, p, author)) continue;
    if (!by.has(p.user_id)) by.set(p.user_id, { user: userOut(author), items: [] });
    by.get(p.user_id).items.push(postOut(req.user, p, author));
  }
  const groups = [...by.values()].sort((a, b) => (a.user.id === me ? -1 : b.user.id === me ? 1 : b.items.at(-1).createdAt - a.items.at(-1).createdAt));
  res.json({ groups });
});
app.get('/api/posts/:id', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p || !canSee(req.user, p, null, { modBypass: true })) return fail(res, 404, 'not_found');
  res.json({ post: postOut(req.user, p) });
});

// ---------- likes, saves, comments ----------
function postFor(req, res) {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p || !canSee(req.user, p) || isLocked(req.user, p)) { fail(res, 404, 'not_found'); return null; }
  return p;
}
app.post('/api/posts/:id/like', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const r = run('INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)', req.user.id, p.id, now());
  if (r.changes && !get("SELECT 1 x FROM notifications WHERE user_id = ? AND actor_id = ? AND type = 'like' AND post_id = ?", p.user_id, req.user.id, p.id)) notify(p.user_id, req.user.id, 'like', p.id);
  res.json({ likes: get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n });
});
app.delete('/api/posts/:id/like', auth, (req, res) => {
  run('DELETE FROM likes WHERE user_id = ? AND post_id = ?', req.user.id, Number(req.params.id));
  res.json({ likes: get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', Number(req.params.id)).n });
});
app.post('/api/posts/:id/save', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  run('INSERT OR IGNORE INTO saves (user_id, post_id, created_at) VALUES (?, ?, ?)', req.user.id, p.id, now());
  res.json({ ok: true });
});
app.delete('/api/posts/:id/save', auth, (req, res) => { run('DELETE FROM saves WHERE user_id = ? AND post_id = ?', req.user.id, Number(req.params.id)); res.json({ ok: true }); });
app.get('/api/saved', auth, (req, res) => {
  const rows = all('SELECT p.* FROM saves s JOIN posts p ON p.id = s.post_id WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 300', req.user.id);
  res.json({ posts: rows.filter((p) => canSee(req.user, p)).map((p) => postOut(req.user, p)) });
});
app.get('/api/posts/:id/comments', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const rows = all(`SELECT c.*, u.username, u.display_name, u.avatar, u.verified, u.verified_label, u.plus_until, u.role FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ? AND (c.status = 'visible' OR c.user_id = ?) ORDER BY c.created_at ASC LIMIT 500`, p.id, req.user.id);
  res.json({ comments: rows.filter((c) => !blockedEither(req.user.id, c.user_id)).map((c) => ({
    id: c.id, text: c.text, createdAt: c.created_at, hidden: c.status !== 'visible',
    user: userOut({ id: c.user_id, username: c.username, display_name: c.display_name, avatar: c.avatar, verified: c.verified, verified_label: c.verified_label, plus_until: c.plus_until, role: c.role }),
    canDelete: c.user_id === req.user.id || p.user_id === req.user.id || isMod(req.user),
  })) });
});
app.post('/api/posts/:id/comments', auth, async (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const text = clean(req.body?.text, 1000);
  if (!text) return fail(res, 400, 'empty');
  if (team.shieldCheck(req.user.id, 'comment')) return fail(res, 403, 'banned');
  const c = await guard.checkText(text);
  if (c.verdict === 'block') { team.log('guardian', 'blocked comment', '@' + req.user.username, c.note); return fail(res, 400, 'text_not_allowed'); }
  const r = run("INSERT INTO comments (post_id, user_id, text, status, created_at) VALUES (?, ?, ?, 'visible', ?)", p.id, req.user.id, text, now());
  const cid = Number(r.lastInsertRowid);
  if (c.verdict === 'review') {
    const rr = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('comment', ?, ?, 'ai', 'guardian', 'Flagged by AI Guardian', ?, 'open', ?)`, cid, req.user.id, c.note, now());
    queueReport(Number(rr.lastInsertRowid));
  }
  notify(p.user_id, req.user.id, 'comment', p.id, text.slice(0, 120));
  res.json({ ok: true, id: cid });
});
app.delete('/api/comments/:id', auth, (req, res) => {
  const c = get('SELECT c.*, p.user_id AS post_owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?', Number(req.params.id));
  if (!c) return fail(res, 404, 'not_found');
  if (c.user_id !== req.user.id && c.post_owner !== req.user.id && !isMod(req.user)) return fail(res, 403, 'forbidden');
  run('DELETE FROM comments WHERE id = ?', c.id);
  res.json({ ok: true });
});

// ---------- users, follows, blocks, search ----------
app.get('/api/search', auth, (req, res) => {
  const q = clean(req.query.q, 40).replace(/^@/, '').replace(/[%_]/g, '');
  if (!q) return res.json({ users: [] });
  const rows = all(`SELECT * FROM users WHERE (username LIKE ? OR display_name LIKE ?) AND (banned_until IS NULL OR banned_until < ?)
    ORDER BY verified DESC, (username = ?) DESC, length(username) LIMIT 25`, q + '%', '%' + q + '%', now(), q.toLowerCase());
  res.json({ users: rows.filter((u) => !blockedEither(req.user.id, u.id)).map(userOut) });
});
function passport(userId, viewer) {
  const rows = all("SELECT * FROM posts WHERE user_id = ? AND country IS NOT NULL AND status = 'ready'", userId);
  const set = new Map();
  for (const p of rows) if (canSee(viewer, p)) set.set(p.country, (set.get(p.country) || 0) + 1);
  return [...set.entries()].map(([code, posts]) => ({ code, posts }));
}
app.get('/api/users/:username', auth, (req, res) => {
  const u = get('SELECT * FROM users WHERE username = ?', String(req.params.username).toLowerCase());
  if (!u || (blockedEither(req.user.id, u.id) && !isMod(req.user))) return fail(res, 404, 'not_found');
  const me = req.user.id === u.id;
  const banned = isBanned(u);
  const canView = me || isMod(req.user) || (!banned && (!u.private || follows(req.user.id, u.id)));
  const rows = canView ? all(`SELECT * FROM posts WHERE user_id = ? AND kind IN ('photo','reel') AND audience != 'album' ${me ? '' : "AND status = 'ready'"} ORDER BY created_at DESC LIMIT 300`, u.id) : [];
  res.json({
    user: { ...userOut(u), bio: u.bio, banner: mediaUrl(u.banner), song: parseMusic(u.song), private: !!u.private, banned: banned && (me || isMod(req.user)) ? true : undefined },
    counts: {
      posts: get("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND kind IN ('photo','reel') AND audience != 'album' AND status = 'ready'", u.id).n,
      followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", u.id).n,
      following: get("SELECT COUNT(*) n FROM follows WHERE follower_id = ? AND status = 'accepted'", u.id).n,
    },
    follow: me ? null : followState(req.user.id, u.id),
    followsYou: !me && follows(u.id, req.user.id),
    blocked: !!get('SELECT 1 x FROM blocks WHERE blocker_id = ? AND blocked_id = ?', req.user.id, u.id),
    canView,
    posts: rows.filter((p) => me || canSee(req.user, p, u, { modBypass: true })).map((p) => postOut(req.user, p, u)),
    passport: canView ? passport(u.id, req.user) : [],
  });
});
// People you may know: friends of friends first, then active and popular accounts.
app.get('/api/suggestions', auth, (req, res) => {
  const me = req.user.id;
  const rows = all(`SELECT u.*,
      (SELECT COUNT(*) FROM follows f1 JOIN follows f2 ON f2.follower_id = f1.followee_id WHERE f1.follower_id = ? AND f1.status = 'accepted' AND f2.followee_id = u.id AND f2.status = 'accepted') mutual,
      (SELECT COUNT(*) FROM follows WHERE followee_id = u.id AND status = 'accepted') fans,
      (SELECT 1 FROM follows WHERE follower_id = u.id AND followee_id = ? AND status = 'accepted') follows_me
    FROM users u WHERE u.id != ? AND (u.banned_until IS NULL OR u.banned_until < ?)
      AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?)
      AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?) AND u.id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)
    ORDER BY follows_me DESC, mutual DESC, u.is_ai ASC, fans DESC, u.last_seen DESC LIMIT 20`, me, me, me, now(), me, me, me);
  res.json({ users: rows.map((u) => ({ ...userOut(u), reason: u.follows_me ? 'follows_you' : u.mutual ? 'mutual' : 'popular', mutual: u.mutual })) });
});
app.get('/api/users/:id/list/:which', auth, (req, res) => {
  const id = Number(req.params.id);
  const u = get('SELECT * FROM users WHERE id = ?', id);
  if (!u) return fail(res, 404, 'not_found');
  if (u.private && u.id !== req.user.id && !follows(req.user.id, u.id) && !isMod(req.user)) return res.json({ users: [] });
  const rows = req.params.which === 'followers'
    ? all("SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND f.status = 'accepted' ORDER BY f.created_at DESC LIMIT 500", id)
    : all("SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND f.status = 'accepted' ORDER BY f.created_at DESC LIMIT 500", id);
  res.json({ users: rows.filter((x) => !blockedEither(req.user.id, x.id)).map(userOut) });
});
app.post('/api/users/:id/follow', auth, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u || u.id === req.user.id || blockedEither(req.user.id, u.id)) return fail(res, 400, 'cannot_follow');
  if (team.shieldCheck(req.user.id, 'follow')) return fail(res, 403, 'banned');
  const status = u.private ? 'pending' : 'accepted';
  const r = run('INSERT OR IGNORE INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, ?, ?)', req.user.id, u.id, status, now());
  if (r.changes) notify(u.id, req.user.id, status === 'pending' ? 'follow_request' : 'follow');
  res.json({ follow: followState(req.user.id, u.id) });
});
app.delete('/api/users/:id/follow', auth, (req, res) => {
  run('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?', req.user.id, Number(req.params.id));
  res.json({ follow: null });
});
app.delete('/api/users/:id/follower', auth, (req, res) => {
  run('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?', Number(req.params.id), req.user.id);
  res.json({ ok: true });
});
app.get('/api/requests', auth, (req, res) => {
  const rows = all("SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC", req.user.id);
  res.json({ users: rows.map(userOut) });
});
app.post('/api/requests/:id/:action', auth, (req, res) => {
  const id = Number(req.params.id);
  if (req.params.action === 'accept') {
    const r = run("UPDATE follows SET status = 'accepted' WHERE follower_id = ? AND followee_id = ? AND status = 'pending'", id, req.user.id);
    if (r.changes) notify(id, req.user.id, 'follow_accepted');
  } else run("DELETE FROM follows WHERE follower_id = ? AND followee_id = ? AND status = 'pending'", id, req.user.id);
  res.json({ ok: true });
});
app.post('/api/users/:id/block', auth, (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return fail(res, 400, 'bad_request');
  run('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)', req.user.id, id);
  run('DELETE FROM follows WHERE (follower_id = ? AND followee_id = ?) OR (follower_id = ? AND followee_id = ?)', req.user.id, id, id, req.user.id);
  res.json({ ok: true });
});
app.delete('/api/users/:id/block', auth, (req, res) => { run('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', req.user.id, Number(req.params.id)); res.json({ ok: true }); });
app.get('/api/blocked', auth, (req, res) => {
  res.json({ users: all('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ?', req.user.id).map(userOut) });
});

// ---------- notifications & badges ----------
app.get('/api/notifications', auth, (req, res) => {
  const rows = all('SELECT n.*, u.username, u.display_name, u.avatar, u.verified, u.plus_until, u.role FROM notifications n LEFT JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 100', req.user.id);
  res.json({ items: rows.map((n) => {
    const p = n.post_id ? get('SELECT id, media, thumb, is_video, user_id, unlock_at FROM posts WHERE id = ?', n.post_id) : null;
    return { id: n.id, type: n.type, text: n.text, read: !!n.read, createdAt: n.created_at, postId: n.post_id,
      thumb: p && !(p.unlock_at > now() && p.user_id !== req.user.id) ? mediaUrl(p.is_video ? p.thumb : p.media) : null,
      actor: n.actor_id ? userOut({ id: n.actor_id, username: n.username, display_name: n.display_name, avatar: n.avatar, verified: n.verified, plus_until: n.plus_until, role: n.role }) : null };
  }) });
});
app.post('/api/notifications/read', auth, (req, res) => { run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id); res.json({ ok: true }); });
app.get('/api/badges', auth, (req, res) => {
  const id = req.user.id;
  res.json({
    notifications: get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read = 0', id).n,
    messages: get('SELECT COUNT(*) n FROM messages WHERE to_id = ? AND read = 0', id).n,
    requests: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'pending'", id).n,
    admin: isMod(req.user) ? get("SELECT (SELECT COUNT(*) FROM reports WHERE status = 'open') + (SELECT COUNT(*) FROM appeals WHERE status = 'open') + (SELECT COUNT(*) FROM verify_requests WHERE status = 'open') n").n : 0,
  });
});

// ---------- direct messages ----------
function canMessage(me, other) {
  if (!other || other.id === me.id || blockedEither(me.id, other.id) || isBanned(other)) return false;
  return !other.private || follows(other.id, me.id) || follows(me.id, other.id);
}
app.get('/api/conversations', auth, (req, res) => {
  const me = req.user.id;
  const rows = all(`SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other, MAX(created_at) AS last
    FROM messages WHERE from_id = ? OR to_id = ? GROUP BY other ORDER BY last DESC LIMIT 100`, me, me, me);
  res.json({ conversations: rows.map((r) => {
    const u = get('SELECT * FROM users WHERE id = ?', r.other);
    if (!u || blockedEither(me, u.id)) return null;
    const m = get('SELECT text, from_id, created_at FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 1', me, u.id, u.id, me);
    return { user: userOut(u), last: m.text.slice(0, 80), lastMine: m.from_id === me, at: m.created_at,
      unread: get('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND to_id = ? AND read = 0', u.id, me).n };
  }).filter(Boolean) });
});
app.get('/api/messages/:userId', auth, (req, res) => {
  const me = req.user.id, other = get('SELECT * FROM users WHERE id = ?', Number(req.params.userId));
  if (!other) return fail(res, 404, 'not_found');
  const after = Number(req.query.after) || 0;
  const rows = all('SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND id > ? ORDER BY id DESC LIMIT 200', me, other.id, other.id, me, after).reverse();
  run('UPDATE messages SET read = 1 WHERE from_id = ? AND to_id = ? AND read = 0', other.id, me);
  res.json({ user: userOut(other), canMessage: canMessage(req.user, other), messages: rows.map((m) => ({ id: m.id, text: m.text, mine: m.from_id === me, createdAt: m.created_at, read: !!m.read })) });
});
app.post('/api/messages/:userId', auth, async (req, res) => {
  const other = get('SELECT * FROM users WHERE id = ?', Number(req.params.userId));
  if (!canMessage(req.user, other)) return fail(res, 403, 'cannot_message');
  const text = clean(req.body?.text, 2000);
  if (!text) return fail(res, 400, 'empty');
  if (team.shieldCheck(req.user.id, 'message')) return fail(res, 403, 'banned');
  const c = await guard.checkText(text);
  if (c.verdict === 'block') { team.log('guardian', 'blocked message', '@' + req.user.username, c.note); return fail(res, 400, 'text_not_allowed'); }
  const r = run('INSERT INTO messages (from_id, to_id, text, read, created_at) VALUES (?, ?, ?, 0, ?)', req.user.id, other.id, text, now());
  if (c.verdict === 'review') {
    const rr = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('message', ?, ?, 'ai', 'guardian', 'Flagged by AI Guardian', ?, 'open', ?)`, Number(r.lastInsertRowid), req.user.id, c.note, now());
    queueReport(Number(rr.lastInsertRowid));
  }
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});

// ---------- circles ----------
app.get('/api/circles', auth, (req, res) => {
  const rows = all('SELECT * FROM circles WHERE owner_id = ? ORDER BY name', req.user.id);
  res.json({ circles: rows.map((c) => ({ id: c.id, name: c.name, members: all('SELECT u.* FROM circle_members m JOIN users u ON u.id = m.user_id WHERE m.circle_id = ?', c.id).map(userOut) })) });
});
app.post('/api/circles', auth, (req, res) => {
  const name = clean(req.body?.name, 40);
  if (!name) return fail(res, 400, 'empty');
  if (get('SELECT COUNT(*) n FROM circles WHERE owner_id = ?', req.user.id).n >= 20) return fail(res, 400, 'too_many');
  const r = run('INSERT INTO circles (owner_id, name, created_at) VALUES (?, ?, ?)', req.user.id, name, now());
  res.json({ id: Number(r.lastInsertRowid) });
});
app.delete('/api/circles/:id', auth, (req, res) => { run('DELETE FROM circles WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id); res.json({ ok: true }); });
app.post('/api/circles/:id/members', auth, (req, res) => {
  const c = get('SELECT * FROM circles WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  const u = get('SELECT * FROM users WHERE username = ?', clean(req.body?.username, 30).replace(/^@/, '').toLowerCase());
  if (!c || !u || u.id === req.user.id) return fail(res, 404, 'not_found');
  run('INSERT OR IGNORE INTO circle_members (circle_id, user_id) VALUES (?, ?)', c.id, u.id);
  res.json({ ok: true });
});
app.delete('/api/circles/:id/members/:uid', auth, (req, res) => {
  const c = get('SELECT * FROM circles WHERE id = ? AND owner_id = ?', Number(req.params.id), req.user.id);
  if (c) run('DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?', c.id, Number(req.params.uid));
  res.json({ ok: true });
});

// ---------- shared albums ----------
const albumFor = (req, id) => get('SELECT a.* FROM albums a JOIN album_members m ON m.album_id = a.id WHERE a.id = ? AND m.user_id = ?', id, req.user.id);
app.get('/api/albums', auth, (req, res) => {
  const rows = all('SELECT a.* FROM albums a JOIN album_members m ON m.album_id = a.id WHERE m.user_id = ? ORDER BY a.created_at DESC', req.user.id);
  res.json({ albums: rows.map((a) => {
    const cover = get("SELECT media, thumb, is_video FROM posts WHERE album_id = ? AND status = 'ready' ORDER BY created_at DESC LIMIT 1", a.id);
    return { id: a.id, title: a.title, mine: a.owner_id === req.user.id,
      count: get("SELECT COUNT(*) n FROM posts WHERE album_id = ? AND status = 'ready'", a.id).n,
      members: get('SELECT COUNT(*) n FROM album_members WHERE album_id = ?', a.id).n,
      cover: cover ? mediaUrl(cover.is_video ? cover.thumb : cover.media) : null };
  }) });
});
app.post('/api/albums', auth, (req, res) => {
  const title = clean(req.body?.title, 60);
  if (!title) return fail(res, 400, 'empty');
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  const id = tx(() => {
    const r = run('INSERT INTO albums (owner_id, title, join_code, created_at) VALUES (?, ?, ?, ?)', req.user.id, title, code, now());
    run('INSERT INTO album_members (album_id, user_id) VALUES (?, ?)', Number(r.lastInsertRowid), req.user.id);
    return Number(r.lastInsertRowid);
  });
  res.json({ id });
});
app.post('/api/albums/join', auth, (req, res) => {
  if (limited('join:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'too_many');
  const a = get('SELECT * FROM albums WHERE join_code = ?', clean(req.body?.code, 20).toUpperCase());
  if (!a) return fail(res, 404, 'not_found');
  if (blockedEither(a.owner_id, req.user.id)) return fail(res, 404, 'not_found');
  run('INSERT OR IGNORE INTO album_members (album_id, user_id) VALUES (?, ?)', a.id, req.user.id);
  notify(a.owner_id, req.user.id, 'album_join', null, a.title);
  res.json({ id: a.id });
});
app.get('/api/albums/:id', auth, (req, res) => {
  const a = albumFor(req, Number(req.params.id));
  if (!a) return fail(res, 404, 'not_found');
  const posts = all('SELECT * FROM posts WHERE album_id = ? ORDER BY created_at ASC', a.id).filter((p) => canSee(req.user, p));
  res.json({
    album: { id: a.id, title: a.title, code: a.join_code, mine: a.owner_id === req.user.id, recapStatus: a.recap_status },
    members: all('SELECT u.* FROM album_members m JOIN users u ON u.id = m.user_id WHERE m.album_id = ?', a.id).map(userOut),
    posts: posts.map((p) => postOut(req.user, p)),
  });
});
app.post('/api/albums/:id/recap', auth, (req, res) => {
  const a = albumFor(req, Number(req.params.id));
  if (!a) return fail(res, 404, 'not_found');
  if (a.recap_status === 'processing') return fail(res, 409, 'busy');
  const items = all("SELECT * FROM posts WHERE album_id = ? AND status = 'ready' AND kind != 'moment' AND caption NOT LIKE 'Recap:%' ORDER BY created_at ASC", a.id);
  if (items.length < 2) return fail(res, 400, 'need_more');
  run("UPDATE albums SET recap_status = 'processing' WHERE id = ?", a.id);
  const r = run(`INSERT INTO posts (user_id, kind, caption, is_video, audience, album_id, status, created_at) VALUES (?, 'reel', ?, 1, 'album', ?, 'processing', ?)`, req.user.id, 'Recap: ' + a.title, a.id, now());
  const pid = Number(r.lastInsertRowid);
  res.json({ ok: true, postId: pid });
  media.enqueue(() => media.makeRecap(items, a.title)).then((out) => {
    run("UPDATE posts SET media = ?, thumb = ?, width = ?, height = ?, duration = ?, status = 'ready' WHERE id = ?", out.media, out.thumb, out.width, out.height, out.duration, pid);
    run("UPDATE albums SET recap_status = 'ready' WHERE id = ?", a.id);
    for (const m of all('SELECT user_id FROM album_members WHERE album_id = ?', a.id)) notify(m.user_id, null, 'recap', pid, a.title);
  }).catch(() => {
    run('DELETE FROM posts WHERE id = ?', pid);
    run("UPDATE albums SET recap_status = 'failed' WHERE id = ?", a.id);
  });
});
app.delete('/api/albums/:id', auth, (req, res) => {
  const a = albumFor(req, Number(req.params.id));
  if (!a) return fail(res, 404, 'not_found');
  if (a.owner_id === req.user.id) {
    const files = all('SELECT media, thumb FROM posts WHERE album_id = ?', a.id);
    run('DELETE FROM albums WHERE id = ?', a.id);
    for (const f of files) media.remove(f.media, f.thumb);
  } else {
    run('DELETE FROM album_members WHERE album_id = ? AND user_id = ?', a.id, req.user.id);
  }
  res.json({ ok: true });
});

// ---------- reports, appeals, verification, helper ----------
const REPORT_REASONS = ['spam', 'nudity', 'hate', 'bullying', 'violence', 'selfharm', 'illegal', 'impersonation', 'minor', 'threat', 'other'];
app.post('/api/reports', auth, (req, res) => {
  const b = req.body || {};
  if (limited('report:' + req.user.id, 30, 3600e3)) return fail(res, 429, 'too_many');
  const type = ['post', 'comment', 'user', 'message'].includes(b.targetType) ? b.targetType : null;
  const reason = REPORT_REASONS.includes(b.reason) ? b.reason : null;
  if (!type || !reason) return fail(res, 400, 'bad_request');
  const id = Number(b.targetId);
  let authorId = null;
  if (type === 'post') authorId = get('SELECT user_id FROM posts WHERE id = ?', id)?.user_id;
  if (type === 'comment') authorId = get('SELECT user_id FROM comments WHERE id = ?', id)?.user_id;
  if (type === 'user') authorId = get('SELECT id FROM users WHERE id = ?', id)?.id;
  if (type === 'message') authorId = get('SELECT from_id FROM messages WHERE id = ? AND to_id = ?', id, req.user.id)?.from_id;
  if (!authorId) return fail(res, 404, 'not_found');
  if (get("SELECT 1 x FROM reports WHERE target_type = ? AND target_id = ? AND reporter_id = ? AND status = 'open'", type, id, req.user.id)) return res.json({ ok: true });
  const r = run(`INSERT INTO reports (target_type, target_id, author_id, reporter_id, source, reason, details, status, created_at) VALUES (?, ?, ?, ?, 'user', ?, ?, 'open', ?)`,
    type, id, authorId, req.user.id, reason, clean(b.details, 500), now());
  queueReport(Number(r.lastInsertRowid));
  res.json({ ok: true });
});

function reportContent(r) {
  if (r.target_type === 'post') { const p = get('SELECT * FROM posts WHERE id = ?', r.target_id); return p ? { text: `${p.kind}${p.is_video ? ' (video)' : ''}, caption: "${p.caption}"`, post: p } : null; }
  if (r.target_type === 'comment') { const c = get('SELECT * FROM comments WHERE id = ?', r.target_id); return c ? { text: c.text, comment: c } : null; }
  if (r.target_type === 'message') { const m = get('SELECT * FROM messages WHERE id = ?', r.target_id); return m ? { text: m.text, message: m } : null; }
  if (r.target_type === 'user') { const u = get('SELECT * FROM users WHERE id = ?', r.target_id); return u ? { text: `username @${u.username}, name "${u.display_name}", bio "${u.bio}"`, user: u } : null; }
  return null;
}
// One strike per removed item (several reports on the same post count once).
const strikes = (uid) => get("SELECT COUNT(DISTINCT target_type || ':' || target_id) n FROM reports WHERE author_id = ? AND decision = 'remove' AND handled_at > ?", uid, now() - 30 * DAY).n;

// Shared by AI Judge and human mods.
function applyDecision(reportId, action, actor, note) {
  const r = get('SELECT * FROM reports WHERE id = ?', reportId);
  if (!r || r.status !== 'open') return false;
  const c = reportContent(r);
  const byAi = !actor;
  const who = byAi ? null : actor.id;
  const same = all("SELECT id FROM reports WHERE target_type = ? AND target_id = ? AND status = 'open'", r.target_type, r.target_id).map((x) => x.id);
  const close = (status) => { const tag = note ? `${byAi ? 'Judge' : '@' + actor.username}: ${note}` : null;
    for (const id of same) run("UPDATE reports SET status = ?, decision = ?, handled_by = ?, handled_at = ?, ai_score = CASE WHEN ? IS NULL THEN ai_score WHEN ai_score IS NULL OR ai_score = '' THEN ? ELSE ai_score || ' | ' || ? END WHERE id = ?", status, action, who, now(), tag, tag, tag, id); };
  if (!c) { close('dismissed'); return true; }
  if (action === 'remove') {
    if (c.post) { run("UPDATE posts SET status = 'removed' WHERE id = ?", c.post.id); notify(c.post.user_id, null, 'removed', c.post.id, note || r.reason); }
    if (c.comment) { run("UPDATE comments SET status = 'hidden' WHERE id = ?", c.comment.id); notify(c.comment.user_id, null, 'comment_removed', c.comment.post_id, `${c.comment.id}|${note || r.reason}`); }
    if (c.message) run("UPDATE messages SET text = '[removed by moderation]' WHERE id = ?", c.message.id);
    if (c.user) { run("UPDATE users SET bio = '', display_name = username WHERE id = ?", c.user.id); notify(c.user.id, null, 'profile_cleared', null, note || r.reason); }
    close('resolved');
    const n = strikes(r.author_id);
    if (n >= 3) {
      const au = get('SELECT * FROM users WHERE id = ?', r.author_id);
      if (au && au.role === 'user' && !isBanned(au)) {
        run('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?', now() + 7 * DAY, `7-day ban: ${n} rule breaks in 30 days.`, au.id);
        run('DELETE FROM sessions WHERE user_id = ?', au.id);
        byAi ? team.log('judge', 'ban 7 days', '@' + au.username, `${n} strikes`) : modLog(actor, 'ban 7 days (strikes)', '@' + au.username, `${n} strikes`);
      }
    }
  } else if (action === 'warn') {
    run('INSERT INTO warnings (user_id, by_id, reason, created_at) VALUES (?, ?, ?, ?)', r.author_id, who, note || r.reason, now());
    notify(r.author_id, null, 'warning', c.post?.id || c.comment?.post_id || null, note || r.reason);
    close('resolved');
  } else {
    if (c.post && c.post.status === 'hidden') run("UPDATE posts SET status = 'ready' WHERE id = ?", c.post.id);
    close('dismissed');
  }
  const target = `${r.target_type} #${r.target_id}`;
  byAi ? team.log('judge', action, target, note) : modLog(actor, action + ' (report)', target, note);
  return true;
}

let judgeChain = Promise.resolve();
function queueReport(id) {
  judgeChain = judgeChain.then(async () => {
    const r = get('SELECT * FROM reports WHERE id = ?', id);
    if (!r || r.status !== 'open') return;
    const c = reportContent(r);
    if (!c) return applyDecision(id, 'dismiss', null, 'content no longer exists');
    const verdict = await team.judge({ type: r.target_type, reason: r.reason, details: r.details, content: c.text, guardian: r.ai_score, authorStrikes: strikes(r.author_id) });
    if (verdict.action === 'escalate') {
      run('UPDATE reports SET ai_score = ? WHERE id = ?', `${r.ai_score ? r.ai_score + ' | ' : ''}Judge: needs a human – ${verdict.reason}`, id);
      team.log('judge', 'escalated to owner', `${r.target_type} #${r.target_id}`, verdict.reason);
      return;
    }
    applyDecision(id, verdict.action, null, verdict.reason);
  }).catch(() => {});
}

app.post('/api/appeals', auth, (req, res) => {
  const b = req.body || {};
  const type = ['ban', 'post', 'comment'].includes(b.targetType) ? b.targetType : null;
  const text = clean(b.text, 1000);
  if (!type || !text) return fail(res, 400, 'bad_request');
  const tid = Number(b.targetId) || 0;
  if (type === 'ban' && !isBanned(req.user)) return fail(res, 400, 'bad_request');
  if (type === 'post' && !get("SELECT 1 x FROM posts WHERE id = ? AND user_id = ? AND status IN ('removed','hidden')", tid, req.user.id)) return fail(res, 400, 'bad_request');
  if (type === 'comment' && !get("SELECT 1 x FROM comments WHERE id = ? AND user_id = ? AND status = 'hidden'", tid, req.user.id)) return fail(res, 400, 'bad_request');
  if (get("SELECT 1 x FROM appeals WHERE user_id = ? AND target_type = ? AND COALESCE(target_id, 0) = ? AND status = 'open'", req.user.id, type, Number(b.targetId) || 0)) return fail(res, 409, 'already_appealed');
  run('INSERT INTO appeals (user_id, target_type, target_id, text, status, created_at) VALUES (?, ?, ?, ?, ?, ?)', req.user.id, type, Number(b.targetId) || null, text, 'open', now());
  res.json({ ok: true });
});
app.get('/api/appeals', auth, (req, res) => {
  res.json({ appeals: all('SELECT id, target_type, target_id, text, status, decision, created_at FROM appeals WHERE user_id = ? ORDER BY id DESC', req.user.id) });
});

app.post('/api/verify', auth, async (req, res) => {
  const b = req.body || {};
  if (req.user.verified) return fail(res, 400, 'already_verified');
  if (get("SELECT 1 x FROM verify_requests WHERE user_id = ? AND (status = 'open' OR (status = 'rejected' AND handled_at > ?))", req.user.id, now() - 30 * DAY)) return fail(res, 409, 'already_requested');
  const category = ['creator', 'artist', 'athlete', 'public_figure', 'journalist', 'brand', 'organisation', 'other'].includes(b.category) ? b.category : 'other';
  const reason = clean(b.reason, 800), links = clean(b.links, 800);
  if (reason.length < 10 || !links) return fail(res, 400, 'bad_request');
  const r = run('INSERT INTO verify_requests (user_id, category, reason, links, status, created_at) VALUES (?, ?, ?, ?, ?, ?)', req.user.id, category, reason, links, 'open', now());
  res.json({ ok: true });
  const u = req.user;
  const stats = { ageDays: Math.floor((now() - u.created_at) / DAY), posts: get("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND status = 'ready'", u.id).n, followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", u.id).n };
  const advice = await team.verifyAdvice({ category, reason, links }, u, stats);
  if (advice) { run('UPDATE verify_requests SET note = ? WHERE id = ?', advice, Number(r.lastInsertRowid)); team.log('verify', 'advice', '@' + u.username, advice); }
});
app.get('/api/verify', auth, (req, res) => {
  res.json({ request: get('SELECT category, status, created_at, handled_at FROM verify_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1', req.user.id) || null });
});

app.post('/api/helper', auth, async (req, res) => {
  if (limited('helper:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'too_many');
  const answer = await team.helper(clean(req.body?.question, 800), Array.isArray(req.body?.history) ? req.body.history : []);
  res.json({ answer, offline: !answer });
});

// ---------- ads ----------
function pickAds(user, placement, n) {
  if (n <= 0) return [];
  const t = now();
  const rows = all(`SELECT * FROM ads WHERE active = 1 AND (placement = ? OR placement = 'both') AND (start_at IS NULL OR start_at <= ?) AND (end_at IS NULL OR end_at >= ?) AND media IS NOT NULL`, placement, t, t);
  // Targeting uses only country and language the user chose in settings – contextual, no tracking.
  const fit = rows.filter((a) => (!a.countries || (user.country && a.countries.split(',').includes(user.country))) && (!a.langs || a.langs.split(',').includes(user.lang)));
  const chosen = fit.sort(() => Math.random() - 0.5).slice(0, n);
  for (const a of chosen) run('UPDATE ads SET impressions = impressions + 1 WHERE id = ?', a.id);
  return chosen.map((a) => ({ id: a.id, advertiser: a.advertiser, caption: a.caption, media: mediaUrl(a.media), thumb: mediaUrl(a.thumb), isVideo: !!a.is_video, width: a.width, height: a.height, cta: a.cta, hasLink: !!a.link_url }));
}
app.get('/ad/:id', auth, (req, res) => {
  const a = get('SELECT * FROM ads WHERE id = ?', Number(req.params.id));
  if (!a || !a.link_url || !/^https?:\/\//.test(a.link_url)) return res.redirect('/');
  run('UPDATE ads SET clicks = clicks + 1 WHERE id = ?', a.id);
  res.redirect(a.link_url);
});

// ---------- music: Spotify (embed) and Kring Sounds (royalty-free library mixed into spins) ----------
// Spotify is used only through its official embed player: we never copy Spotify audio into videos.
const SPOTIFY_ID = process.env.SPOTIFY_CLIENT_ID || '', SPOTIFY_SECRET = process.env.SPOTIFY_CLIENT_SECRET || '';
function cleanMusic(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'spotify' && /^[A-Za-z0-9]{22}$/.test(String(m.id))) {
    const thumb = /^https:\/\/(i\.scdn\.co|image-cdn-[a-z]{2}\.spotifycdn\.com)\/[\w\-/.]+$/.test(String(m.thumb || '')) ? m.thumb : null;
    return { type: 'spotify', id: m.id, title: clean(m.title, 100) || 'Spotify', artist: clean(m.artist, 100), thumb };
  }
  if (m.type === 'sound') {
    const s = get('SELECT * FROM sounds WHERE id = ?', Number(m.id));
    return s ? { type: 'sound', id: s.id, title: s.title, artist: s.artist } : null;
  }
  return null;
}
async function fetchJson(url, opts = {}) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}
let spotifyToken = { value: null, until: 0 };
async function spotifyAuth() {
  if (spotifyToken.value && spotifyToken.until > now() + 60e3) return spotifyToken.value;
  const j = await fetchJson('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(SPOTIFY_ID + ':' + SPOTIFY_SECRET).toString('base64') }, body: 'grant_type=client_credentials' });
  spotifyToken = { value: j.access_token, until: now() + j.expires_in * 1000 };
  return spotifyToken.value;
}
const trackOut = (t) => ({ type: 'spotify', id: t.id, title: t.name, artist: (t.artists || []).map((a) => a.name).join(', '), thumb: t.album?.images?.slice(-2)[0]?.url || null });
app.get('/api/music/config', auth, (req, res) => res.json({ spotifySearch: !!(SPOTIFY_ID && SPOTIFY_SECRET) }));
app.get('/api/music/lookup', auth, async (req, res) => {
  const m = String(req.query.url || '').match(/(?:open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/);
  if (!m) return fail(res, 400, 'bad_music');
  try {
    if (SPOTIFY_ID && SPOTIFY_SECRET) {
      const t = await fetchJson('https://api.spotify.com/v1/tracks/' + m[1], { headers: { authorization: 'Bearer ' + (await spotifyAuth()) } });
      return res.json({ track: cleanMusic(trackOut(t)) });
    }
    const o = await fetchJson('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + m[1]));
    res.json({ track: cleanMusic({ type: 'spotify', id: m[1], title: o.title, artist: '', thumb: o.thumbnail_url }) });
  } catch { res.json({ track: cleanMusic({ type: 'spotify', id: m[1], title: 'Spotify', artist: '' }) }); }
});
app.get('/api/music/search', auth, async (req, res) => {
  if (!SPOTIFY_ID || !SPOTIFY_SECRET) return res.json({ tracks: [], disabled: true });
  if (limited('spotify:' + req.user.id, 60, 3600e3)) return fail(res, 429, 'too_many');
  const q = clean(req.query.q, 80); if (!q) return res.json({ tracks: [] });
  try {
    const j = await fetchJson(`https://api.spotify.com/v1/search?type=track&limit=10&q=${encodeURIComponent(q)}`, { headers: { authorization: 'Bearer ' + (await spotifyAuth()) } });
    res.json({ tracks: (j.tracks?.items || []).map(trackOut).map(cleanMusic).filter(Boolean) });
  } catch { res.json({ tracks: [], error: true }); }
});
app.get('/api/sounds', auth, (req, res) => {
  res.json({ sounds: all('SELECT * FROM sounds ORDER BY id DESC LIMIT 200').map((s) => ({ id: s.id, title: s.title, artist: s.artist, duration: s.duration, url: mediaUrl(s.file), license: s.license })) });
});

// ---------- watch signals for the algorithm ----------
app.post('/api/views', auth, (req, res) => {
  const id = Number(req.body?.postId), ms = Math.max(0, Math.min(600000, Number(req.body?.ms) || 0)), done = req.body?.completed ? 1 : 0;
  if (!id || !get('SELECT 1 x FROM posts WHERE id = ?', id)) return res.json({ ok: true });
  run(`INSERT INTO views (user_id, post_id, ms, completed, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, post_id) DO UPDATE SET ms = MAX(ms, excluded.ms), completed = MAX(completed, excluded.completed), created_at = excluded.created_at`, req.user.id, id, ms, done, now());
  res.json({ ok: true });
});

// ---------- statistics (only for people who allowed statistics cookies) ----------
app.post('/api/stats', (req, res) => {
  const b = req.body || {};
  if (!b.consent) return res.json({ ok: true });
  if (limited('stats:' + req.ip, 300, 3600e3)) return res.json({ ok: true });
  const page = String(b.page || '/').replace(/^\/(u|p|messages|albums)\/[^/?]+.*/, '/$1/…').replace(/\?.*$/, '').slice(0, 40);
  const ua = String(req.get('user-agent') || '');
  const device = /iPad|Tablet/i.test(ua) ? 'tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'mobile' : 'desktop';
  const day = new Date().toISOString().slice(0, 10);
  // A visitor id that changes every day and can't be traced back to a person.
  const visitor = sha(SECRET + day + (req.user ? 'u' + req.user.id : 'v' + clean(b.vid, 40) + req.ip)).slice(0, 16);
  run('INSERT INTO stats_views (day, visitor, page, device, country, lang, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    day, visitor, page, device, req.user?.country || null, LANGS.includes(b.lang) ? b.lang : null, Math.max(0, Math.min(3600e3, Number(b.ms) || 0)), now());
  res.json({ ok: true });
});
setInterval(() => run('DELETE FROM stats_views WHERE created_at < ?', now() - 395 * DAY), 6 * 3600e3).unref();

// ---------- log in with Mastodon (European, decentralised) ----------
const oauthStates = new Map();
const originOf = (req) => (APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
function cleanInstance(s) {
  const h = String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^@?[^@]*@/, '').replace(/\/.*$/, '');
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(h) ? h : null;
}
app.post('/api/auth/mastodon/start', async (req, res) => {
  if (limited('mast:' + req.ip, 20, 3600e3)) return fail(res, 429, 'too_many');
  const inst = cleanInstance(req.body?.instance);
  if (!inst) return fail(res, 400, 'bad_instance');
  const redirect = originOf(req) + '/api/auth/mastodon/callback';
  try {
    let a = get('SELECT * FROM oauth_apps WHERE instance = ? AND redirect = ?', inst, redirect);
    if (!a) {
      const j = await fetchJson(`https://${inst}/api/v1/apps`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Kring', redirect_uris: redirect, scopes: 'read:accounts', website: originOf(req) }) });
      run('INSERT OR REPLACE INTO oauth_apps (instance, redirect, client_id, client_secret) VALUES (?, ?, ?, ?)', inst, redirect, j.client_id, j.client_secret);
      a = get('SELECT * FROM oauth_apps WHERE instance = ? AND redirect = ?', inst, redirect);
    }
    const state = crypto.randomBytes(18).toString('hex');
    oauthStates.set(state, { inst, redirect, at: now() });
    res.set('Set-Cookie', `kring_oauth=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=900${req.secure ? '; Secure' : ''}`);
    res.json({ url: `https://${inst}/oauth/authorize?client_id=${encodeURIComponent(a.client_id)}&scope=read:accounts&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&state=${state}` });
  } catch { fail(res, 400, 'instance_unreachable'); }
});
const pendingMastodon = new Map();
app.get('/api/auth/mastodon/callback', async (req, res) => {
  const st = oauthStates.get(String(req.query.state || ''));
  oauthStates.delete(String(req.query.state || ''));
  if (!st || cookie(req, 'kring_oauth') !== req.query.state || now() - st.at > 15 * 60e3 || !req.query.code) return res.redirect('/#/login?err=mastodon');
  try {
    const a = get('SELECT * FROM oauth_apps WHERE instance = ? AND redirect = ?', st.inst, st.redirect);
    const tok = await fetchJson(`https://${st.inst}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant_type: 'authorization_code', client_id: a.client_id, client_secret: a.client_secret, redirect_uri: st.redirect, code: String(req.query.code), scope: 'read:accounts' }) });
    const acc = await fetchJson(`https://${st.inst}/api/v1/accounts/verify_credentials`, { headers: { authorization: 'Bearer ' + tok.access_token } });
    const mid = `${acc.id}@${st.inst}`;
    const u = get('SELECT * FROM users WHERE mastodon_id = ?', mid);
    if (u) { setSession(req, res, u.id); return res.redirect('/#/'); }
    const t = crypto.randomBytes(18).toString('hex');
    pendingMastodon.set(t, { mid, at: now(), suggest: String(acc.username || '').toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 30), name: clean(acc.display_name || acc.username, 50), acct: `@${acc.username}@${st.inst}` });
    res.redirect('/#/mastodon/' + t);
  } catch { res.redirect('/#/login?err=mastodon'); }
});
app.get('/api/auth/mastodon/pending/:t', (req, res) => {
  const p = pendingMastodon.get(req.params.t);
  if (!p || now() - p.at > 30 * 60e3) return fail(res, 404, 'not_found');
  res.json({ suggest: p.suggest, name: p.name, acct: p.acct });
});
app.post('/api/auth/mastodon/finish', async (req, res) => {
  const b = req.body || {}, p = pendingMastodon.get(String(b.t || ''));
  if (!p || now() - p.at > 30 * 60e3) return fail(res, 400, 'reset_invalid');
  if (limited('signup:' + req.ip, 5, 3600e3)) return fail(res, 429, 'too_many');
  const username = clean(b.username, 30).toLowerCase(), birthdate = clean(b.birthdate, 10);
  if (!/^[a-z0-9._]{3,30}$/.test(username) || /^[._]|[._]$|\.\./.test(username)) return fail(res, 400, 'bad_username');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || ageOf(birthdate) < 0) return fail(res, 400, 'bad_birthdate');
  if (ageOf(birthdate) < MIN_AGE) return fail(res, 400, 'too_young');
  if (!b.acceptTerms) return fail(res, 400, 'accept_terms');
  if (get('SELECT 1 x FROM users WHERE username = ?', username)) return fail(res, 409, 'username_taken');
  const displayName = clean(b.displayName, 50) || p.name || username;
  const nameCheck = await guard.checkText(`${username.replace(/[._]+/g, ' ')}. ${displayName}`);
  if (nameCheck.verdict !== 'ok') return fail(res, 400, 'name_not_allowed');
  const lang = LANGS.includes(b.lang) ? b.lang : 'en';
  const country = COUNTRY_CODES.has(String(b.country || '').toLowerCase()) ? String(b.country).toLowerCase() : null;
  const r = run(`INSERT INTO users (username, email, display_name, pass_hash, birthdate, role, lang, country, mastodon_id, created_at) VALUES (?, ?, ?, ?, ?, 'user', ?, ?, ?, ?)`,
    username, 'mastodon:' + p.mid, displayName, await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), birthdate, lang, country, p.mid, now());
  pendingMastodon.delete(String(b.t));
  setSession(req, res, Number(r.lastInsertRowid));
  res.json({ ok: true });
});
setInterval(() => { for (const [k, v] of oauthStates) if (now() - v.at > 15 * 60e3) oauthStates.delete(k); for (const [k, v] of pendingMastodon) if (now() - v.at > 30 * 60e3) pendingMastodon.delete(k); }, 600e3).unref();

// ---------- media (only for signed-in users who may see it) ----------
app.get('/media/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-f0-9]{32}\.(jpg|mp4|m4a)$/.test(name)) return res.sendStatus(404);
  if (!req.user) return res.sendStatus(401);
  const ok = (() => {
    if (get('SELECT 1 x FROM users WHERE avatar = ? OR banner = ?', name, name)) return true;
    if (get('SELECT 1 x FROM ads WHERE media = ? OR thumb = ?', name, name)) return true;
    if (get('SELECT 1 x FROM sounds WHERE file = ?', name)) return true;
    const p = get('SELECT * FROM posts WHERE media = ? OR thumb = ?', name, name);
    if (!p) return false;
    if (isLocked(req.user, p) && !isMod(req.user)) return false;
    return canSee(req.user, p, null, { modBypass: true });
  })();
  if (!ok) return res.sendStatus(404);
  res.sendFile(media.mediaPath(name), { maxAge: '7d', immutable: true, headers: { 'Cache-Control': 'private, max-age=604800, immutable' } });
});

// ---------- admin / mod panel ----------
const admin = express.Router();
admin.use(auth, modOnly);
admin.get('/overview', async (req, res) => {
  const n = (sql, ...a) => get(sql, ...a).n;
  const report = get('SELECT * FROM ai_reports ORDER BY id DESC LIMIT 1');
  res.json({
    stats: {
      users: n('SELECT COUNT(*) n FROM users'), newUsers: n('SELECT COUNT(*) n FROM users WHERE created_at > ?', now() - DAY),
      active: n('SELECT COUNT(*) n FROM users WHERE last_seen > ?', now() - DAY), posts: n("SELECT COUNT(*) n FROM posts WHERE status = 'ready'"),
      reports: n("SELECT COUNT(*) n FROM reports WHERE status = 'open'"), appeals: n("SELECT COUNT(*) n FROM appeals WHERE status = 'open'"),
      verify: n("SELECT COUNT(*) n FROM verify_requests WHERE status = 'open'"), banned: n('SELECT COUNT(*) n FROM users WHERE banned_until > ?', now()),
      aiActions: n('SELECT COUNT(*) n FROM mod_log WHERE actor_id IS NULL AND created_at > ?', now() - DAY),
      adImpressions: n('SELECT COALESCE(SUM(impressions), 0) n FROM ads'), adClicks: n('SELECT COALESCE(SUM(clicks), 0) n FROM ads'),
    },
    ai: { guardian: await guard.status(), llm: await team.llmStatus() },
    report: report ? { day: report.day, summary: report.summary } : null,
    role: req.user.role,
  });
});
admin.post('/report-now', ownerOnly, async (req, res) => res.json({ summary: await team.dailyReport(true) }));
admin.get('/reports', (req, res) => {
  const status = ['open', 'resolved', 'dismissed'].includes(req.query.status) ? req.query.status : 'open';
  const rows = all('SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT 100', status);
  res.json({ reports: rows.map((r) => {
    const c = reportContent(r);
    const author = r.author_id ? get('SELECT * FROM users WHERE id = ?', r.author_id) : null;
    const reporter = r.reporter_id ? get('SELECT * FROM users WHERE id = ?', r.reporter_id) : null;
    return { id: r.id, type: r.target_type, targetId: r.target_id, reason: r.reason, details: r.details, ai: r.ai_score, source: r.source, status: r.status, decision: r.decision, createdAt: r.created_at,
      author: userOut(author), reporter: userOut(reporter), text: c?.post?.caption ?? c?.comment?.text ?? c?.message?.text ?? (c?.user ? c.user.bio : null),
      post: c?.post ? { id: c.post.id, media: mediaUrl(c.post.media), thumb: mediaUrl(c.post.thumb), isVideo: !!c.post.is_video, status: c.post.status } : null,
      count: get('SELECT COUNT(*) n FROM reports WHERE target_type = ? AND target_id = ?', r.target_type, r.target_id).n };
  }) });
});
admin.post('/reports/:id', (req, res) => {
  const action = ['remove', 'warn', 'dismiss'].includes(req.body?.action) ? req.body.action : null;
  if (!action) return fail(res, 400, 'bad_request');
  res.json({ ok: applyDecision(Number(req.params.id), action, req.user, clean(req.body?.note, 300) || null) });
});
admin.get('/users', (req, res) => {
  const q = clean(req.query.q, 60).replace(/^@/, '').replace(/[%_]/g, '');
  const filter = req.query.filter;
  let where = '1=1'; const args = [];
  if (q) { where += ' AND (username LIKE ? OR display_name LIKE ? OR email LIKE ?)'; args.push('%' + q + '%', '%' + q + '%', '%' + q + '%'); }
  if (filter === 'banned') { where += ' AND banned_until > ?'; args.push(now()); }
  if (filter === 'staff') where += " AND role != 'user'";
  if (filter === 'verified') where += ' AND verified = 1';
  const rows = all(`SELECT * FROM users WHERE ${where} ORDER BY created_at DESC LIMIT 100`, ...args);
  res.json({ users: rows.map((u) => ({ ...userOut(u), email: isOwner(req.user) ? u.email : undefined, role: u.role, createdAt: u.created_at, lastSeen: u.last_seen,
    age: ageOf(u.birthdate), banned: isBanned(u) ? { until: u.banned_until, permanent: u.banned_until >= PERMANENT, reason: u.ban_reason } : null,
    warnings: get('SELECT COUNT(*) n FROM warnings WHERE user_id = ?', u.id).n, strikes: strikes(u.id),
    posts: get('SELECT COUNT(*) n FROM posts WHERE user_id = ?', u.id).n, plus: hasPlus(u) })) });
});
const targetUser = (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) { fail(res, 404, 'not_found'); return null; }
  if (u.role === 'owner' || (u.role === 'mod' && !isOwner(req.user))) { fail(res, 403, 'forbidden'); return null; }
  return u;
};
admin.post('/users/:id/ban', (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  const days = req.body?.permanent ? null : Math.max(1, Math.min(365, Number(req.body?.days) || 7));
  const reason = clean(req.body?.reason, 300) || 'Breaking the community rules.';
  const until = days ? now() + days * DAY : PERMANENT;
  run('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?', until, reason, u.id);
  run('DELETE FROM sessions WHERE user_id = ?', u.id);
  if (!days && req.body?.banEmail) run('INSERT OR IGNORE INTO banned_emails (email, reason, created_at) VALUES (?, ?, ?)', u.email, reason, now());
  modLog(req.user, days ? `ban ${days} days` : 'permanent ban', '@' + u.username, reason);
  res.json({ ok: true });
});
admin.post('/users/:id/unban', (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  run('UPDATE users SET banned_until = NULL, ban_reason = NULL WHERE id = ?', u.id);
  run('DELETE FROM banned_emails WHERE email = ?', u.email);
  modLog(req.user, 'unban', '@' + u.username, clean(req.body?.reason, 300));
  res.json({ ok: true });
});
admin.post('/users/:id/warn', (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  const reason = clean(req.body?.reason, 300);
  if (!reason) return fail(res, 400, 'empty');
  run('INSERT INTO warnings (user_id, by_id, reason, created_at) VALUES (?, ?, ?, ?)', u.id, req.user.id, reason, now());
  notify(u.id, null, 'warning', null, reason);
  modLog(req.user, 'warning', '@' + u.username, reason);
  res.json({ ok: true });
});
admin.post('/users/:id/verify', (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return fail(res, 404, 'not_found');
  const on = !!req.body?.verified;
  run('UPDATE users SET verified = ?, verified_label = ? WHERE id = ?', on ? 1 : 0, on ? clean(req.body?.label, 40) || null : null, u.id);
  if (on) notify(u.id, null, 'verified');
  modLog(req.user, on ? 'gave badge' : 'removed badge', '@' + u.username, req.body?.label);
  res.json({ ok: true });
});
admin.post('/users/:id/role', ownerOnly, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  const role = ['mod', 'user', 'owner'].includes(req.body?.role) ? req.body.role : null;
  if (!u || !role || u.id === req.user.id) return fail(res, 400, 'bad_request');
  run('UPDATE users SET role = ? WHERE id = ?', role, u.id);
  modLog(req.user, 'role → ' + role, '@' + u.username);
  res.json({ ok: true });
});
admin.post('/users/:id/plus', ownerOnly, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return fail(res, 404, 'not_found');
  const days = Math.max(0, Math.min(3650, Number(req.body?.days) || 0));
  run('UPDATE users SET plus_until = ? WHERE id = ?', days ? now() + days * DAY : null, u.id);
  modLog(req.user, days ? `Kring+ ${days} days` : 'Kring+ removed', '@' + u.username);
  res.json({ ok: true });
});
admin.post('/users/:id/reset-link', (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  const token = crypto.randomBytes(24).toString('hex');
  run('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), u.id, now() + DAY);
  modLog(req.user, 'password reset link', '@' + u.username);
  res.json({ path: '/#/reset/' + token });
});
admin.delete('/users/:id', ownerOnly, (req, res) => {
  const u = targetUser(req, res); if (!u) return;
  modLog(req.user, 'deleted account', '@' + u.username, clean(req.body?.reason, 300));
  deleteUser(u.id);
  res.json({ ok: true });
});
admin.post('/posts/:id/restore', (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p || !['removed', 'hidden'].includes(p.status)) return fail(res, 400, 'bad_request');
  run("UPDATE posts SET status = 'ready' WHERE id = ?", p.id);
  modLog(req.user, 'restored post', 'post #' + p.id);
  res.json({ ok: true });
});
admin.get('/verify', (req, res) => {
  const rows = all("SELECT * FROM verify_requests WHERE status = 'open' ORDER BY id ASC LIMIT 100");
  res.json({ requests: rows.map((r) => {
    const u = get('SELECT * FROM users WHERE id = ?', r.user_id);
    return { id: r.id, category: r.category, reason: r.reason, links: r.links, ai: r.note, createdAt: r.created_at, user: userOut(u),
      followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", r.user_id).n, ageDays: Math.floor((now() - u.created_at) / DAY) };
  }) });
});
admin.post('/verify/:id', (req, res) => {
  const r = get("SELECT * FROM verify_requests WHERE id = ? AND status = 'open'", Number(req.params.id));
  if (!r) return fail(res, 404, 'not_found');
  const ok = req.body?.decision === 'approve';
  run('UPDATE verify_requests SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?', ok ? 'approved' : 'rejected', req.user.id, now(), r.id);
  if (ok) run('UPDATE users SET verified = 1, verified_label = ? WHERE id = ?', clean(req.body?.label, 40) || null, r.user_id);
  notify(r.user_id, null, ok ? 'verified' : 'verify_rejected');
  const u = get('SELECT username FROM users WHERE id = ?', r.user_id);
  modLog(req.user, ok ? 'approved badge' : 'rejected badge', '@' + u.username);
  res.json({ ok: true });
});
admin.get('/appeals', (req, res) => {
  const rows = all("SELECT * FROM appeals WHERE status = 'open' ORDER BY id ASC LIMIT 100");
  res.json({ appeals: rows.map((a) => {
    const u = get('SELECT * FROM users WHERE id = ?', a.user_id);
    let context = null;
    if (a.target_type === 'ban') context = { banReason: u.ban_reason, until: u.banned_until };
    if (a.target_type === 'post') { const p = get('SELECT * FROM posts WHERE id = ?', a.target_id); if (p) context = { post: { id: p.id, caption: p.caption, media: mediaUrl(p.media), thumb: mediaUrl(p.thumb), isVideo: !!p.is_video, status: p.status, ai: p.ai_note } }; }
    if (a.target_type === 'comment') { const c = get('SELECT * FROM comments WHERE id = ?', a.target_id); if (c) context = { comment: c.text }; }
    return { id: a.id, type: a.target_type, targetId: a.target_id, text: a.text, createdAt: a.created_at, user: userOut(u), context };
  }) });
});
admin.post('/appeals/:id', (req, res) => {
  const a = get("SELECT * FROM appeals WHERE id = ? AND status = 'open'", Number(req.params.id));
  if (!a) return fail(res, 404, 'not_found');
  const overturn = req.body?.decision === 'overturn';
  const note = clean(req.body?.note, 500);
  if (overturn) {
    if (a.target_type === 'ban') run('UPDATE users SET banned_until = NULL, ban_reason = NULL WHERE id = ?', a.user_id);
    if (a.target_type === 'post') run("UPDATE posts SET status = 'ready' WHERE id = ? AND user_id = ?", a.target_id, a.user_id);
    if (a.target_type === 'comment') run("UPDATE comments SET status = 'visible' WHERE id = ? AND user_id = ?", a.target_id, a.user_id);
    if (a.target_type !== 'ban') run("UPDATE reports SET decision = 'overturned' WHERE target_type = ? AND target_id = ? AND decision = 'remove'", a.target_type, a.target_id);
  }
  run('UPDATE appeals SET status = ?, decision = ?, decided_by = ?, decided_at = ? WHERE id = ?', overturn ? 'overturned' : 'upheld', note || null, req.user.id, now(), a.id);
  notify(a.user_id, null, overturn ? 'appeal_won' : 'appeal_lost', a.target_type === 'post' ? a.target_id : null, note);
  modLog(req.user, overturn ? 'appeal accepted' : 'appeal rejected', `${a.target_type} (appeal #${a.id})`, note);
  res.json({ ok: true });
});
admin.get('/log', (req, res) => {
  const who = req.query.who === 'ai' ? 'AND actor_id IS NULL' : req.query.who === 'humans' ? 'AND actor_id IS NOT NULL' : '';
  res.json({ log: all(`SELECT * FROM mod_log WHERE 1=1 ${who} ORDER BY id DESC LIMIT 200`) });
});
admin.get('/ai-reports', ownerOnly, (req, res) => res.json({ reports: all('SELECT day, summary, stats FROM ai_reports ORDER BY id DESC LIMIT 30') }));
// Ads (owner only)
admin.get('/ads', ownerOnly, (req, res) => res.json({ ads: all('SELECT * FROM ads ORDER BY id DESC').map((a) => ({ ...a, media: mediaUrl(a.media), thumb: mediaUrl(a.thumb) })) }));
admin.post('/ads', ownerOnly, withUpload(upload.single('file')), async (req, res) => {
  const f = req.file, b = req.body || {};
  const cleanup = () => f && fs.rmSync(f.path, { force: true });
  const advertiser = clean(b.advertiser, 60);
  if (!f || !advertiser) { cleanup(); return fail(res, 400, 'bad_request'); }
  const link = clean(b.link, 500);
  if (link && !/^https?:\/\/[^\s]+$/.test(link)) { cleanup(); return fail(res, 400, 'bad_link'); }
  try {
    const isVideo = /^video\//.test(f.mimetype);
    const out = isVideo ? await media.processVideo(f.path) : await media.processPhoto(f.path);
    const codes = (s) => clean(s, 400).toLowerCase().split(/[\s,]+/).filter(Boolean).join(',');
    run(`INSERT INTO ads (advertiser, caption, media, thumb, is_video, width, height, link_url, cta, countries, langs, placement, start_at, end_at, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`, advertiser, clean(b.caption, 500), out.media, out.thumb || null, isVideo ? 1 : 0, out.width, out.height,
      link || null, clean(b.cta, 30) || 'Learn more', codes(b.countries), codes(b.langs), ['feed', 'reels', 'both'].includes(b.placement) ? b.placement : 'both',
      Number(b.startAt) || null, Number(b.endAt) || null, now());
    modLog(req.user, 'created ad', advertiser);
    res.json({ ok: true });
  } catch { fail(res, 400, 'bad_media'); } finally { cleanup(); }
});
admin.post('/ads/:id', ownerOnly, (req, res) => {
  run('UPDATE ads SET active = ? WHERE id = ?', req.body?.active ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});
admin.delete('/ads/:id', ownerOnly, (req, res) => {
  const a = get('SELECT * FROM ads WHERE id = ?', Number(req.params.id));
  if (a) { run('DELETE FROM ads WHERE id = ?', a.id); media.remove(a.media, a.thumb); modLog(req.user, 'deleted ad', a.advertiser); }
  res.json({ ok: true });
});
// Kring Sounds: only upload music you made yourself or that is royalty-free (for example CC0).
admin.post('/sounds', withUpload(multer({ dest: media.TMP, limits: { fileSize: 40 * 1024 * 1024, files: 1 }, fileFilter: (req, f, cb) => cb(null, /^audio\//.test(f.mimetype)) }).single('file')), async (req, res) => {
  const f = req.file, b = req.body || {};
  if (!f || !clean(b.title, 80)) { if (f) fs.rmSync(f.path, { force: true }); return fail(res, 400, 'bad_request'); }
  try {
    const out = await media.processSound(f.path);
    run('INSERT INTO sounds (title, artist, file, duration, license, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', clean(b.title, 80), clean(b.artist, 80), out.file, out.duration, clean(b.license, 120) || null, req.user.id, now());
    modLog(req.user, 'added sound', clean(b.title, 80));
    res.json({ ok: true });
  } catch { fail(res, 400, 'bad_media'); } finally { fs.rmSync(f.path, { force: true }); }
});
admin.delete('/sounds/:id', (req, res) => {
  const s = get('SELECT * FROM sounds WHERE id = ?', Number(req.params.id));
  if (s) { run('DELETE FROM sounds WHERE id = ?', s.id); media.remove(s.file); modLog(req.user, 'deleted sound', s.title); }
  res.json({ ok: true });
});
admin.post('/users/:id/ai', ownerOnly, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return fail(res, 404, 'not_found');
  run('UPDATE users SET is_ai = ? WHERE id = ?', req.body?.ai ? 1 : 0, u.id);
  modLog(req.user, req.body?.ai ? 'marked as AI account' : 'unmarked AI account', '@' + u.username);
  res.json({ ok: true });
});
admin.delete('/ai-users', ownerOnly, (req, res) => {
  const list = all("SELECT id, username FROM users WHERE is_ai = 1 AND email LIKE '%@kring.local'");
  for (const u of list) deleteUser(u.id);
  modLog(req.user, 'removed AI test users', `${list.length} accounts`);
  res.json({ removed: list.length });
});
admin.get('/stats', ownerOnly, (req, res) => {
  const days = Math.max(7, Math.min(90, Number(req.query.days) || 14));
  const from = new Date(now() - (days - 1) * DAY).toISOString().slice(0, 10);
  const perDay = all('SELECT day, COUNT(DISTINCT visitor) visitors, COUNT(*) views, AVG(ms) ms FROM stats_views WHERE day >= ? GROUP BY day ORDER BY day', from);
  const pages = all('SELECT page, COUNT(*) n, AVG(ms) ms FROM stats_views WHERE day >= ? GROUP BY page ORDER BY n DESC LIMIT 12', from);
  const devices = all('SELECT device k, COUNT(DISTINCT visitor) n FROM stats_views WHERE day >= ? GROUP BY device ORDER BY n DESC', from);
  const countries = all('SELECT country k, COUNT(DISTINCT visitor) n FROM stats_views WHERE day >= ? AND country IS NOT NULL GROUP BY country ORDER BY n DESC LIMIT 10', from);
  const langs = all('SELECT lang k, COUNT(DISTINCT visitor) n FROM stats_views WHERE day >= ? AND lang IS NOT NULL GROUP BY lang ORDER BY n DESC LIMIT 10', from);
  const consenting = get('SELECT COUNT(*) n FROM users WHERE consent_analytics = 1').n, total = get('SELECT COUNT(*) n FROM users').n;
  res.json({ days, from, perDay, pages, devices, countries, langs, consent: { yes: consenting, total } });
});
app.use('/api/admin', admin);

app.use('/api', (req, res) => fail(res, 404, 'not_found'));

// ---------- static app ----------
app.use('/flags', express.static(path.join(path.dirname(require.resolve('flag-icons/country.json')), 'flags', '4x3'), { maxAge: '30d', immutable: true }));
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, p) => { if (/\.(html|webmanifest)$|sw\.js$/.test(p)) res.set('Cache-Control', 'no-cache'); },
}));
app.get(/^\/(?!api|media|flags).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Daily AI Analyst report at 08:00 (server time) or later if the machine was off.
setInterval(() => { if (new Date().getHours() >= 8) team.dailyReport().catch(() => {}); }, 15 * 60e3).unref();
// Clean old sessions, tokens and temp files.
setInterval(() => {
  run('DELETE FROM sessions WHERE expires_at < ?', now());
  run('DELETE FROM reset_tokens WHERE expires_at < ?', now());
  for (const f of fs.readdirSync(media.TMP)) { const p = path.join(media.TMP, f); try { if (now() - fs.statSync(p).mtimeMs > DAY) fs.rmSync(p, { force: true }); } catch {} }
}, 3600e3).unref();
// The owner always carries the badge, labelled Founder.
run("UPDATE users SET verified = 1, verified_label = COALESCE(verified_label, 'Founder') WHERE role = 'owner'");
// Posts stuck in "processing" after a restart failed.
run("UPDATE posts SET status = 'failed' WHERE status = 'processing' AND created_at < ?", now() - 60e3);
run("UPDATE albums SET recap_status = 'failed' WHERE recap_status = 'processing'");
for (const r of all("SELECT id FROM reports WHERE status = 'open' AND (ai_score IS NULL OR ai_score NOT LIKE '%Judge:%')")) queueReport(r.id);

const server = app.listen(PORT, () => console.log(`Kring is running on http://localhost:${PORT}`));
server.keepAliveTimeout = 65000; // longer than most proxies/phones, avoids dropped uploads
// One-time AI test accounts from /seed (removed again via Kring HQ > Users).
// Waits until the owner has signed up, so the AI users can follow and greet them.
const seedTimer = setInterval(() => {
  if (!get("SELECT 1 x FROM users WHERE role = 'owner'")) return;
  clearInterval(seedTimer);
  require('./src/seed').seedAiUsers((m) => { console.log(m); team.log('analyst', 'seeded', 'AI test users', m); }).catch((e) => console.error('Seed failed:', e.message));
}, 5000);
server.headersTimeout = 66000;
server.requestTimeout = 30 * 60e3; // big reel uploads on slow connections
