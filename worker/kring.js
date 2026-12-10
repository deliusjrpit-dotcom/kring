// Kring app server, running inside one Cloudflare Durable Object (data stored in the EU jurisdiction).
// The routes are the same as the original Node/Express server; see shim.js for the small Express-like layer.
import { DurableObject } from 'cloudflare:workers';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import COUNTRY_JSON from 'flag-icons/country.json';
import { Router, upload } from './shim.js';
import { bindDb, get, all, run, tx, meta, temp } from './db.js';
import * as media from './media.js';
import { cleanJpeg, videoExt, audioExt, stripMp4Meta, sealKey, encryptStore, loadDecrypted, randomKeyHex } from './media.js';
import * as guard from './guard.js';
import * as team from './team.js';
import { nameProblem } from './names.js';
import { sendMail, mailReady, MAIL } from './mail.js';
import * as algo from './algo.js';
import { seedAiUsers } from './seed.js';

let ENV = {};
let OWNER_EMAIL = '', CONTACT_EMAIL = '', APP_URL = '', SPOTIFY_ID = '', SPOTIFY_SECRET = '', SECRET = '';
const MIN_AGE = 16;
const DAY = 864e5;
const PERMANENT = 8e15;
const INDEPENDENCE_GOAL = 100; // from this many real users, Kring moves to fully European hosting
const app = new Router();
const removeFiles = (...names) => { media.remove(ENV, ...names).catch(() => {}); };

// Recovery details: a backup e-mail (Proton Mail recommended) and an optional phone number.
function cleanRecovery(b) {
  const recoveryEmail = clean(b.recoveryEmail, 200).toLowerCase() || null;
  const rawPhone = clean(b.phone, 30);
  const phone = rawPhone.replace(/[\s().-]/g, '') || null;
  if (recoveryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(recoveryEmail)) return { error: 'bad_recovery_email' };
  if (phone && !/^\+?\d{8,15}$/.test(phone)) return { error: 'bad_phone' };
  return { recoveryEmail, phone };
}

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
const mediaUrl = (n) => (n ? (n.includes('/') ? '/' + n : '/media/' + n) : null);
const hasPlus = (u) => !!(u && u.plus_until && u.plus_until > now());
const parseMusic = (j) => {
  let m; try { m = j ? JSON.parse(j) : null; } catch { return null; }
  if (m && m.type === 'sound') { const s = get('SELECT file FROM sounds WHERE id = ?', Number(m.id)); if (!s) return null; m.url = mediaUrl(s.file); }
  if (m && m.type === 'deezer') m.url = '/api/music/preview/' + m.id;
  else if (m && m.preview) m.url = '/api/music/preview/' + m.preview;
  return m;
};

const COUNTRIES = COUNTRY_JSON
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
const deviceName = (ua) => { ua = String(ua || ''); const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'; return `${br} · ${os}`; };
// ---------- two-step login (TOTP, works with any authenticator app such as Proton Authenticator) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = (buf) => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]; return out; };
const b32dec = (s) => { let bits = ''; for (const c of s.replace(/=+$/, '')) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); } const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
function totpAt(secret, step) { const msg = Buffer.alloc(8); msg.writeUInt32BE(Math.floor(step / 0x100000000), 0); msg.writeUInt32BE(step >>> 0, 4); const h = crypto.createHmac('sha1', b32dec(secret)).update(msg).digest(); const o = h[h.length - 1] & 15; return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0'); }
function totpOk(secret, code) { code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return false; const st = Math.floor(now() / 30000); return [-1, 0, 1].some((d) => totpAt(secret, st + d) === code); }
// ---------- several accounts on one device (max 4) ----------
// Every logged-in account on this device keeps its own session; the tokens live in a second HttpOnly cookie.
const MAX_ACCOUNTS = 4;
function deviceAccounts(req) {
  const toks = [...new Set([...String(cookie(req, 'kring_accts') || '').split('.'), cookie(req, 'kring_sid') || ''].filter((x) => /^[0-9a-f]{64}$/.test(x)))].slice(-8);
  const out = [], seen = new Set();
  for (const token of toks) {
    const s = get('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', sha(token));
    if (!s || s.expires_at <= now() || seen.has(s.user_id)) continue;
    seen.add(s.user_id); out.push({ token, userId: s.user_id });
  }
  return out;
}
const sessCookie = (req, name, val) => `${name}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${val ? 60 * 86400 : 0}${req.secure ? '; Secure' : ''}`;
function setAccounts(req, res, list) { res.set('Set-Cookie', sessCookie(req, 'kring_accts', list.map((a) => a.token).join('.'))); }
// Room for one more account on this device? (logging in again to an account that is already here is always fine)
const accountRoom = (req, userId) => deviceAccounts(req).filter((a) => a.userId !== userId).length < MAX_ACCOUNTS;
// IP addresses are kept for security only (logins, spam and bots), at most 90 days, and only the owner sees them (data vault).
const ipOf = (req) => (String(req.ip || '').trim().slice(0, 45) || null);
function setSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ua, ip, country) VALUES (?, ?, ?, ?, ?, ?, ?)', sha(token), userId, now(), now() + 60 * DAY, deviceName(req.get('user-agent')), ipOf(req), clean(req.get('x-geo-country'), 2).toLowerCase() || null);
  run('UPDATE users SET last_ip = ?, last_ip_at = ?, signup_ip = COALESCE(signup_ip, ?) WHERE id = ?', ipOf(req), now(), ipOf(req), userId);
  res.set('Set-Cookie', sessCookie(req, 'kring_sid', token));
  const others = deviceAccounts(req).filter((a) => a.userId !== userId);
  setAccounts(req, res, [...others.slice(-(MAX_ACCOUNTS - 1)), { token, userId }]);
}
// Log out of the current account; if other accounts are logged in on this device, switch to the most recent one.
function clearSession(req, res) {
  const t = cookie(req, 'kring_sid');
  if (t) run('DELETE FROM sessions WHERE token_hash = ?', sha(t));
  const rest = deviceAccounts(req).filter((a) => a.token !== t);
  res.set('Set-Cookie', sessCookie(req, 'kring_sid', rest.length ? rest[rest.length - 1].token : ''));
  setAccounts(req, res, rest);
  return rest.length > 0;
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
        run('UPDATE users SET last_seen = ?, last_ip = ?, last_ip_at = ? WHERE id = ?', now(), ipOf(req), now(), req.user.id);
      }
    }
  }
  next();
});
const auth = (req, res, next) => (req.user ? next() : fail(res, 401, 'login_required'));
// Mods must have two-step verification on before they can use Kring HQ.
const modOnly = (req, res, next) => (!isMod(req.user) ? fail(res, 403, 'forbidden') : req.user.role === 'mod' && !req.user.totp_on ? fail(res, 403, 'mod_needs_2fa') : next());
function notifyMods2fa() {
  for (const m of all("SELECT id FROM users WHERE role = 'mod' AND totp_on = 0")) {
    if (!get("SELECT 1 x FROM notifications WHERE user_id = ? AND type = 'staff_2fa' AND created_at > ?", m.id, now() - 7 * DAY)) notify(m.id, null, 'staff_2fa', null, null);
  }
}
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
  if (p.kind === 'moment' && now() - p.created_at > DAY && !get('SELECT 1 x FROM highlight_items WHERE post_id = ?', p.id)) return false;
  if (p.view_once) { const v = get('SELECT at FROM story_views WHERE post_id = ? AND user_id = ?', p.id, viewer.id); if (v && now() - v.at > 120e3) return false; }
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
  const label = u.account_label === 'business' && u.verified ? 'official' : u.account_label || undefined;
  return { id: u.id, username: u.username, displayName: u.display_name, avatar: mediaUrl(u.avatar), verified: !!u.verified, verifiedLabel: u.verified_label || null, plus: hasPlus(u), ai: !!u.is_ai, label, role: u.role === 'user' ? undefined : u.role };
}

function postOut(viewer, p, author) {
  author = author || get('SELECT * FROM users WHERE id = ?', p.user_id);
  const locked = isLocked(viewer, p);
  const o = {
    id: p.id, kind: p.kind, caption: locked ? '' : p.caption, isVideo: !!p.is_video,
    media: locked ? null : mediaUrl(p.media), mediaAlt: locked || !p.media_alt ? undefined : mediaUrl(p.media_alt), edit: p.edit ? JSON.parse(p.edit) : undefined, credit: p.credit || undefined, thumb: locked ? null : mediaUrl(p.thumb),
    width: p.width, height: p.height, duration: p.duration, country: p.country,
    audience: p.audience, unlockAt: p.unlock_at, locked, status: p.status, createdAt: p.created_at,
    music: locked ? null : parseMusic(p.music), aiGenerated: !!p.ai_generated || p.ai_detected >= 0.8, aiDetected: !p.ai_generated && p.ai_detected >= 0.8, political: !!p.political,
    mine: p.user_id === viewer.id, user: userOut(author), follow: p.user_id === viewer.id ? null : followState(viewer.id, p.user_id),
    likes: get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n,
    liked: !!get('SELECT 1 x FROM likes WHERE post_id = ? AND user_id = ?', p.id, viewer.id),
    saved: !!get('SELECT 1 x FROM saves WHERE post_id = ? AND user_id = ?', p.id, viewer.id),
    comments: get("SELECT COUNT(*) n FROM comments WHERE post_id = ? AND status = 'visible'", p.id).n,
    reposts: get('SELECT COUNT(*) n FROM reposts WHERE post_id = ?', p.id).n,
    stickers: locked ? [] : stickersOut(viewer, p), viewOnce: !!p.view_once,
    duo: p.duo_id ? duoOut(get('SELECT * FROM duos WHERE id = ?', p.duo_id)) : null,
    views: p.kind === 'moment' && p.user_id === viewer.id ? get('SELECT COUNT(*) n FROM story_views WHERE post_id = ?', p.id).n : undefined,
    tags: locked ? [] : all('SELECT u.* FROM post_tags t JOIN users u ON u.id = t.user_id WHERE t.post_id = ? ORDER BY t.created_at LIMIT 20', p.id).filter((u) => !blockedEither(viewer.id, u.id)).map(userOut),
    reposted: !!get('SELECT 1 x FROM reposts WHERE post_id = ? AND user_id = ?', p.id, viewer.id),
    repostFriends: all(`SELECT u.* FROM reposts r JOIN users u ON u.id = r.user_id WHERE r.post_id = ? AND (r.user_id = ? OR r.user_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted')) ORDER BY r.created_at DESC LIMIT 3`, p.id, viewer.id, viewer.id).map(userOut),
    canRepost: p.user_id !== viewer.id && p.audience === 'public' && p.kind !== 'moment' && !p.album_id && !author.private,
  };
  if (p.audience === 'circle' && p.circle_id && o.mine) o.circle = get('SELECT name FROM circles WHERE id = ?', p.circle_id)?.name;
  if (p.album_id) { const a = get('SELECT id, title FROM albums WHERE id = ?', p.album_id); if (a) o.album = a; }
  return o;
}

// ---------- tags & story stickers ----------
// Who may tag you: everyone, only people you follow, or nobody (Settings > Privacy).
function canTag(tagger, target) {
  if (!target || target.id === tagger.id || isBanned(target) || blockedEither(tagger.id, target.id)) return false;
  const mode = target.allow_tags || 'everyone';
  if (mode === 'nobody') return false;
  if (mode === 'following') return follows(target.id, tagger.id);
  return true;
}
const STICKERS = ['chain', 'post', 'location', 'weather', 'time', 'mention', 'hashtag', 'text', 'poll', 'emoji', 'ask', 'slider', 'countdown', 'draw'];
const STK_COLORS = ['#ffffff', '#101014', '#ff3d5a', '#ff7a1a', '#ffd60a', '#22c55e', '#14d9c4', '#1d9bf0', '#5b5bff', '#a855f7', '#f472b6', '#8a5a3c', '#ffb02e'];
const TXT_FONTS = ['classic', 'modern', 'neon', 'type', 'serif', 'strong', 'hand'];
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
function cleanStickers(raw, user) {
  let list; try { list = JSON.parse(raw || '[]'); } catch { return { list: [] }; }
  if (!Array.isArray(list)) return { list: [] };
  const out = [], mentions = [];
  for (const s of list.slice(0, 10)) {
    if (!s || !STICKERS.includes(s.type)) continue;
    const o = { type: s.type, x: num(s.x, 0, 1, 0.5), y: num(s.y, 0, 1, 0.5), scale: num(s.scale, 0.5, 2.5, 1), rot: num(s.rot, -45, 45, 0), style: num(s.style, 0, 4, 0) };
    if (s.type === 'location') { o.text = clean(s.text, 60); if (!o.text) continue; o.country = COUNTRY_CODES.has(String(s.country || '').toLowerCase()) ? String(s.country).toLowerCase() : null; }
    if (s.type === 'weather') { o.temp = Math.round(num(s.temp, -60, 60, 0)); o.code = Math.round(num(s.code, 0, 99, 0)); o.place = clean(s.place, 40); }
    if (s.type === 'time') o.text = clean(s.text, 20);
    if (s.type === 'text' || s.type === 'emoji') { o.text = clean(s.text, s.type === 'text' ? 200 : 80); if (!o.text) continue; }
    if (s.type === 'text' && TXT_FONTS.includes(s.font)) { o.font = s.font; o.bg = [0, 1, 2].includes(Number(s.bg)) ? Number(s.bg) : 0; o.align = ['l', 'c', 'r'].includes(s.align) ? s.align : 'c'; }
    if (s.type === 'hashtag') { o.text = clean(s.text, 40).replace(/^#*/, '').replace(/[^\p{L}\p{N}_]/gu, ''); if (!o.text) continue; }
    if (s.type === 'mention') {
      const u = get('SELECT * FROM users WHERE username = ?', clean(s.text, 30).replace(/^@/, '').toLowerCase());
      if (!u || !canTag(user, u)) continue;
      o.text = u.username; o.uid = u.id; mentions.push(u);
    }
    if (s.type === 'text' && STK_COLORS.includes(s.color)) o.color = s.color;
    if (s.type === 'ask') { o.q = clean(s.q, 80) || 'Ask me anything'; }
    if (s.type === 'chain') { o.q = clean(s.q, 60); if (!o.q) continue; const root = Number(s.root) || 0; if (root && get("SELECT 1 x FROM posts WHERE id = ? AND kind = 'moment'", root)) o.root = root; }
    if (s.type === 'slider') { o.q = clean(s.q, 60); o.emoji = [...String(s.emoji || '😍')].slice(0, 2).join('').slice(0, 8); if (!o.q) continue; }
    if (s.type === 'countdown') { o.q = clean(s.q, 50); o.at = Math.round(num(s.at, now() + 60e3, now() + 366 * DAY, 0)); if (!o.q || !o.at) continue; }
    if (s.type === 'draw') {
      // Free drawing: up to 30 strokes, each up to 300 points, coordinates 0–1000 on the photo.
      o.x = 0.5; o.y = 0.5; o.scale = 1; o.rot = 0;
      o.paths = (Array.isArray(s.paths) ? s.paths : []).slice(0, 30).map((pth) => ({ c: STK_COLORS.includes(pth?.c) ? pth.c : '#ffffff', w: Math.round(num(pth?.w, 2, 40, 8)),
        pts: (Array.isArray(pth?.pts) ? pth.pts : []).slice(0, 300).map((pt) => [Math.round(num(pt?.[0], 0, 1000, 0)), Math.round(num(pt?.[1], 0, 1000, 0))]) })).filter((pth) => pth.pts.length >= 2);
      if (!o.paths.length || out.some((x) => x.type === 'draw')) continue;
    }
    if (s.type === 'poll') { o.q = clean(s.q, 80); o.options = (Array.isArray(s.options) ? s.options : []).slice(0, 4).map((x) => clean(x, 30)).filter(Boolean); if (!o.q || o.options.length < 2) continue; }
    out.push(o);
  }
  const words = out.map((o) => [o.text, o.q, o.emoji, ...(o.options || [])].filter(Boolean).join(' ')).join('\n');
  return { list: out, mentions, words };
}
function stickersOut(viewer, p) {
  let list; try { list = p.stickers ? JSON.parse(p.stickers) : []; } catch { list = []; }
  return list.map((s) => {
    if (s.type === 'slider') {
      const r = get('SELECT AVG(value) a, COUNT(*) n FROM slider_votes WHERE post_id = ?', p.id), mine = get('SELECT value FROM slider_votes WHERE post_id = ? AND user_id = ?', p.id, viewer.id)?.value;
      return { ...s, avg: r.n ? Math.round(r.a) : null, votes: r.n, mine: mine ?? null };
    }
    if (s.type === 'chain') { const root = s.root || p.id; return { ...s, root, count: 1 + get(`SELECT COUNT(*) n FROM posts WHERE kind = 'moment' AND id != ? AND (stickers LIKE ? OR stickers LIKE ?)`, root, `%"root":${root},%`, `%"root":${root}}%`).n }; }
    if (s.type === 'countdown') return { ...s, reminded: !!get('SELECT 1 x FROM countdown_reminders WHERE post_id = ? AND user_id = ?', p.id, viewer.id) };
    if (s.type === 'ask' && p.user_id === viewer.id) return { ...s, answers: get('SELECT COUNT(*) n FROM story_answers WHERE post_id = ?', p.id).n };
    if (s.type !== 'poll') return s;
    const counts = s.options.map((_, i) => get('SELECT COUNT(*) n FROM poll_votes WHERE post_id = ? AND option = ?', p.id, i).n);
    const mine = get('SELECT option FROM poll_votes WHERE post_id = ? AND user_id = ?', p.id, viewer.id)?.option;
    return { ...s, counts, mine: mine ?? null };
  });
}
function tagUsers(post, tagger, users) {
  const seen = new Set();
  for (const u of users) {
    if (seen.has(u.id) || !canTag(tagger, u)) continue; seen.add(u.id);
    run('INSERT OR IGNORE INTO post_tags (post_id, user_id, created_at) VALUES (?, ?, ?)', post.id, u.id, now());
    notify(u.id, tagger.id, 'tagged', post.id);
  }
}
function notify(userId, actorId, type, postId, text) {
  if (!userId || userId === actorId) return;
  if (actorId && blockedEither(userId, actorId)) return;
  run('INSERT INTO notifications (user_id, actor_id, type, post_id, text, read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', userId, actorId || null, type, postId || null, text || null, now());
  pushLater(userId);
}
// ---------- phone notifications (Web Push, VAPID) ----------
// The push itself is EMPTY: Google/Apple/Mozilla only see "something new", never the content.
// The phone then asks Kring (in the EU) what the notification says.
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let vapid = null;
async function vapidKeys() {
  if (vapid) return vapid;
  let jwk = meta.get('vapid_jwk'), pub = meta.get('vapid_pub');
  if (!jwk) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey)); pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    meta.set('vapid_jwk', jwk); meta.set('vapid_pub', pub);
  }
  vapid = { pub, key: await crypto.subtle.importKey('jwk', JSON.parse(jwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) };
  return vapid;
}
const PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[\w.-]+\.push\.apple\.com|[\w.-]+\.notify\.windows\.com|[\w.-]+\.push\.services\.mozilla\.com)\//;
async function sendPush(userId) {
  const subs = all('SELECT endpoint FROM push_subs WHERE user_id = ?', userId); if (!subs.length) return;
  const v = await vapidKeys();
  for (const { endpoint } of subs) {
    try {
      const aud = new URL(endpoint).origin;
      const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
      const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud, exp: Math.floor(now() / 1000) + 12 * 3600, sub: CONTACT_EMAIL ? 'mailto:' + CONTACT_EMAIL : (APP_URL || 'https://kring.kringapp.workers.dev') });
      const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, v.key, new TextEncoder().encode(unsigned));
      const r = await fetch(endpoint, { method: 'POST', headers: { TTL: '86400', Urgency: 'normal', Authorization: `vapid t=${unsigned}.${b64u(sig)}, k=${v.pub}`, 'Content-Length': '0' } });
      if (r.status === 404 || r.status === 410) run('DELETE FROM push_subs WHERE endpoint = ?', endpoint);
    } catch {}
  }
}
const lastPush = new Map();
function pushLater(userId) {
  const t = now(); if (t - (lastPush.get(userId) || 0) < 15e3) return; lastPush.set(userId, t);
  sendPush(userId).catch(() => {});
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

// ---------- config & auth ----------
// Selling ads or insights is running a business: in the Netherlands that needs a KVK registration first.
// Until the owner fills in the KVK details, everything that earns money is switched off.
const business = () => { try { const b = JSON.parse(meta.get('business') || 'null'); return b && /^\d{8}$/.test(b.kvk || '') ? b : null; } catch { return null; } };
// ---------- no pretending to be someone else ----------
async function checkName(username, displayName, bio, self = null) {
  if (!get('SELECT 1 x FROM users WHERE is_ai = 0 LIMIT 1')) return null; // the very first account becomes the owner
  const prot = all("SELECT id, username, display_name, role FROM users WHERE (role != 'user' OR verified = 1) AND is_ai = 0 LIMIT 1000")
    .map((p) => ({ id: p.id, owner: p.role === 'owner', names: [p.username, p.display_name] }));
  const askAi = ENV.AI && ENV.AI_TEAM !== 'off' ? (name) => Promise.race([
    team.llm('You check names on a social app. Answer ONLY JSON {"famous":true|false,"who":"text"}. famous = the name clearly is (or pretends to be) a world-famous or nationally famous person, influencer, politician, athlete, band or big brand. Ordinary first names, nicknames and fan accounts (with "fan" in the name) are false.', 'Name: ' + name, true, 8000),
    new Promise((r) => setTimeout(() => r(null), 8000))]) : null;
  return nameProblem({ username, displayName, bio, selfId: self?.id || 0, selfVerified: !!self?.verified, selfRole: self?.role || 'user', protectedNames: prot, askAi });
}
const needBusiness = (req, res, next) => (business() ? next() : fail(res, 403, 'business_needed'));
app.get('/api/config', (req, res) => {
  const users = get("SELECT COUNT(*) n FROM users WHERE is_ai = 0 AND username != 'kring'").n;
  const b = business();
  res.json({ discord: discordReady(), mail: mailReady(ENV), business: b ? { name: b.name, kvk: b.kvk, btw: b.btw || null, address: b.address || null, email: b.email || CONTACT_EMAIL } : null, contactEmail: CONTACT_EMAIL, minAge: MIN_AGE, langs: LANGS, hasUsers: users > 0, countries: COUNTRIES, hosting: { provider: 'Cloudflare', dataRegion: 'EU', users, goal: INDEPENDENCE_GOAL } });
});
app.get('/api/challenge', (req, res) => res.json(makeChallenge()));

app.post('/api/signup', async (req, res) => {
  if (!accountRoom(req, 0)) return fail(res, 400, 'max_accounts');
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
  { const np = await checkName(username, displayName, ''); if (np) return fail(res, 400, np); }
  // Names are short, so be stricter: "review" already counts as not allowed. Split dots/underscores so joined words are seen.
  const nameCheck = await guard.checkText(`${username.replace(/[._]+/g, ' ')}. ${displayName}`);
  if (nameCheck.verdict !== 'ok') return fail(res, 400, 'name_not_allowed');
  const hasOwner = !!get("SELECT 1 x FROM users WHERE role = 'owner'");
  const role = !hasOwner && (!OWNER_EMAIL || OWNER_EMAIL === email) ? 'owner' : 'user';
  const lang = LANGS.includes(b.lang) ? b.lang : 'en';
  const country = COUNTRY_CODES.has(String(b.country || '').toLowerCase()) ? String(b.country).toLowerCase() : null;
  const rec = cleanRecovery(b);
  if (rec.error) return fail(res, 400, rec.error);
  const hash = await bcrypt.hash(b.password, 10);
  const r = run(`INSERT INTO users (username, email, display_name, pass_hash, birthdate, role, lang, country, consent_analytics, consent_ads, recovery_email, phone, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, username, email, displayName, hash, birthdate, role, lang, country,
    b.consent?.analytics ? 1 : 0, b.consent?.ads && ageOf(birthdate) >= 18 ? 1 : 0, rec.recoveryEmail, rec.phone, now());
  const id = Number(r.lastInsertRowid);
  // Under 18: private account by default (they can change it themselves).
  if (ageOf(birthdate) < 18) run('UPDATE users SET private = 1 WHERE id = ?', id);
  // Invited by a friend: remember who, follow them and let them know.
  const inviter = b.invite ? get('SELECT * FROM users WHERE username = ? AND is_ai = 0', clean(b.invite, 30).toLowerCase().replace(/^@/, '')) : null;
  if (inviter && !isBanned(inviter)) {
    run('UPDATE users SET invited_by = ? WHERE id = ?', inviter.id, id);
    run('INSERT OR IGNORE INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, ?, ?)', id, inviter.id, inviter.private ? 'pending' : 'accepted', now());
    notify(inviter.id, id, 'invite_joined', null, null);
  }
  if (role === 'owner') { run("UPDATE users SET verified = 1, verified_label = 'Founder' WHERE id = ?", id); modLog({ id, username }, 'became owner', '@' + username, 'first account'); }
  setSession(req, res, id);
  sendConfirm(id).catch(() => {});
  res.json({ ok: true });
});

// One-time move of the owner account from the first (laptop) version. Only works while Kring has no accounts at all.
const IMPORT_TOKEN_HASH = 'a6e6c5d15ceafd445247fd29731b9dafc6500f82c8ca681c55dc2edc681dfd7c';
app.post('/api/import-owner', async (req, res) => {
  const b = req.body || {};
  if (get('SELECT 1 x FROM users LIMIT 1')) return fail(res, 403, 'forbidden');
  if (typeof b.token !== 'string' || sha(b.token) !== IMPORT_TOKEN_HASH) return fail(res, 403, 'forbidden');
  const u = b.user || {};
  if (!/^[a-z0-9._]{3,30}$/.test(u.username || '') || !/^\$2[aby]\$\d\d\$/.test(u.pass_hash || '')) return fail(res, 400, 'bad_request');
  const img = async (b64) => (b64 ? storeJpeg(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))])) : null);
  const av = await img(u.avatar);
  const id = run(`INSERT INTO users (username, email, display_name, pass_hash, bio, avatar, birthdate, role, verified, verified_label, lang, country, consent_analytics, consent_ads, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'owner', 1, 'Founder', ?, ?, ?, ?, ?, ?)`, u.username, clean(u.email, 200).toLowerCase(), clean(u.display_name, 50) || u.username, u.pass_hash, clean(u.bio, 160),
    av ? av.media : null, clean(u.birthdate, 10), LANGS.includes(u.lang) ? u.lang : 'en', u.country || null, u.consent_analytics ? 1 : 0, u.consent_ads ? 1 : 0, Number(u.created_at) || now(), now()).lastInsertRowid;
  for (const p of (b.posts || []).slice(0, 50)) {
    const m = await img(p.image);
    if (!m) continue;
    run(`INSERT INTO posts (user_id, kind, caption, media, width, height, country, audience, status, created_at) VALUES (?, 'photo', ?, ?, ?, ?, ?, 'public', 'ready', ?)`,
      id, clean(p.caption, 2200), m.media, m.width, m.height, p.country || null, Number(p.created_at) || now());
  }
  modLog({ id, username: u.username }, 'moved account', '@' + u.username, 'from the laptop version');
  setSession(req, res, id);
  res.json({ ok: true });
});

app.post('/api/login', async (req, res) => {
  const b = req.body || {};
  const id = clean(b.login, 200).toLowerCase();
  // Only wrong attempts count: 8 wrong tries for the same account from the same place = wait 10 minutes.
  const key = 'loginfail:' + req.ip + ':' + id, t = now();
  const fails = (buckets.get(key) || []).filter((x) => t - x < 10 * 60e3);
  if (fails.length >= 8) return fail(res, 429, 'too_many');
  const u = get('SELECT * FROM users WHERE username = ? OR email = ?', id.replace(/^@/, ''), id);
  if (!u || typeof b.password !== 'string' || !(await bcrypt.compare(b.password, u.pass_hash))) { fails.push(t); buckets.set(key, fails); return fail(res, 401, 'wrong_login'); }
  if (u.totp_on) {
    if (!b.code) return fail(res, 401, 'needs_2fa');
    if (!totpOk(u.totp_secret, b.code)) { fails.push(t); buckets.set(key, fails); return fail(res, 401, 'wrong_2fa'); }
  }
  buckets.delete(key);
  if (!accountRoom(req, u.id)) return fail(res, 400, 'max_accounts');
  setSession(req, res, u.id);
  notify(u.id, null, 'new_login', null, deviceName(req.get('user-agent')));
  if (u.email_verified) { const m = (MAIL[u.lang] || MAIL.en).login(u.username, deviceName(req.get('user-agent')), new Date().toLocaleString(u.lang === 'nl' ? 'nl-NL' : 'en-GB', { timeZone: 'Europe/Amsterdam' }));
    sendMail(ENV, { to: u.email, subject: m.subject, title: m.title, lines: m.lines, button: { label: m.label, url: appUrl() + '/#/settings/sessions' } }).catch(() => {}); }
  res.json({ ok: true });
});
// ---------- e-mail: forgot password, confirm address ----------
const appUrl = () => (ENV.APP_URL || 'https://kring.kringapp.workers.dev').replace(/\/$/, '');
async function sendConfirm(userId) {
  const u = get('SELECT * FROM users WHERE id = ?', userId); if (!u || u.email_verified || !mailReady(ENV)) return false;
  const token = crypto.randomBytes(24).toString('hex'); temp.set('confirm:' + sha(token), { id: u.id, email: u.email }, 7 * DAY);
  const m = (MAIL[u.lang] || MAIL.en).confirm(u.username);
  return sendMail(ENV, { to: u.email, subject: m.subject, title: m.title, lines: m.lines, button: { label: m.label, url: appUrl() + '/#/confirm/' + token } });
}
// Always answers the same, so nobody can find out which e-mail addresses have an account.
app.post('/api/forgot', async (req, res) => {
  if (!mailReady(ENV)) return res.json({ ok: true, mail: false });
  if (limited('forgot:' + req.ip, 5, 3600e3)) return fail(res, 429, 'too_many');
  const login = clean(req.body?.login, 200).toLowerCase().replace(/^@/, '');
  const u = login && get('SELECT * FROM users WHERE (username = ? OR email = ? OR recovery_email = ?) AND is_ai = 0', login, login, login);
  if (u && !limited('forgot-user:' + u.id, 3, 3600e3)) {
    const token = crypto.randomBytes(24).toString('hex');
    run('INSERT INTO reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), u.id, now() + 3600e3);
    const m = (MAIL[u.lang] || MAIL.en).reset(u.username);
    const to = [u.email, u.recovery_email].filter((x, i, a) => x && a.indexOf(x) === i);
    await sendMail(ENV, { to, subject: m.subject, title: m.title, lines: m.lines, button: { label: m.label, url: appUrl() + '/#/reset/' + token } });
    team.log('helper', 'sent password reset e-mail', '@' + u.username, '');
  }
  res.json({ ok: true, mail: true });
});
app.post('/api/confirm-email', (req, res) => {
  const key = 'confirm:' + sha(String(req.body?.token || '')), c = temp.get(key);
  if (!c) return fail(res, 400, 'reset_invalid');
  const u = get('SELECT * FROM users WHERE id = ?', c.id);
  if (!u || u.email !== c.email) return fail(res, 400, 'reset_invalid');
  run('UPDATE users SET email_verified = 1 WHERE id = ?', u.id); temp.del(key);
  res.json({ ok: true });
});
app.post('/api/me/confirm-email', auth, async (req, res) => {
  if (limited('confirm:' + req.user.id, 3, 3600e3)) return fail(res, 429, 'too_many');
  res.json({ ok: true, sent: await sendConfirm(req.user.id) });
});
app.post('/api/logout', (req, res) => { const switched = clearSession(req, res); res.json({ ok: true, switched }); });
app.get('/api/me/invites', auth, (req, res) => {
  const rows = all('SELECT * FROM users WHERE invited_by = ? ORDER BY created_at DESC LIMIT 100', req.user.id);
  res.json({ link: appUrl() + '/i/' + req.user.username, count: rows.length, users: rows.map(userOut) });
});
app.get('/api/accounts', (req, res) => {
  const cur = req.user?.id;
  const list = deviceAccounts(req).map((a) => { const u = get('SELECT * FROM users WHERE id = ?', a.userId); if (!u) return null;
    return { ...userOut(u), current: u.id === cur, unread: get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read = 0', u.id)?.n || 0 }; }).filter(Boolean);
  res.json({ accounts: list, max: MAX_ACCOUNTS });
});
app.post('/api/accounts/switch', (req, res) => {
  const a = deviceAccounts(req).find((x) => x.userId === Number(req.body?.userId));
  if (!a) return fail(res, 404, 'not_found');
  res.set('Set-Cookie', sessCookie(req, 'kring_sid', a.token));
  res.json({ ok: true });
});
app.post('/api/reset', async (req, res) => {
  const b = req.body || {};
  const r = get('SELECT * FROM reset_tokens WHERE token_hash = ?', sha(String(b.token || '')));
  if (!r || r.expires_at < now()) return fail(res, 400, 'reset_invalid');
  if (typeof b.password !== 'string' || b.password.length < 8) return fail(res, 400, 'bad_password');
  run('UPDATE users SET pass_hash = ? WHERE id = ?', await bcrypt.hash(b.password, 10), r.user_id);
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
    ...userOut(u), email: u.email, bio: u.bio, banner: mediaUrl(u.banner), song: parseMusic(u.song), chronoFeed: !!u.chrono_feed, mastodon: !!u.mastodon_id, discord: !!u.discord_id, recoveryEmail: u.recovery_email || null, phone: u.phone || null, allowTags: u.allow_tags || 'everyone', twoFactor: !!u.totp_on, emailVerified: !!u.email_verified, createdAt: u.created_at, lastPostAt: get('SELECT MAX(created_at) m FROM posts WHERE user_id = ?', u.id).m || 0, pickedCount: (() => { try { return JSON.parse(u.picked_interests || '[]').length; } catch { return 0; } })(), hideAi: !!u.hide_ai, lessPolitics: !!u.less_politics, accountLabel: u.account_label || null, status: statusOut(u), private: !!u.private, role: u.role, lang: u.lang, country: u.country,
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
  if ((b.displayName !== undefined && displayName !== u.display_name) || (b.username !== undefined && clean(b.username, 30).toLowerCase() !== u.username) || (b.bio !== undefined && bio !== u.bio)) {
    const np = await checkName(b.username !== undefined ? clean(b.username, 30).toLowerCase() : u.username, displayName, bio, u);
    if (np) return fail(res, 400, np);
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
  if (b.song !== undefined) song = b.song ? JSON.stringify(await withPreview(cleanMusic(b.song))) : null;
  if (b.song && !cleanMusic(b.song)) return fail(res, 400, 'bad_music');
  let recoveryEmail = u.recovery_email, phone = u.phone;
  if (b.recoveryEmail !== undefined || b.phone !== undefined) {
    const rec = cleanRecovery({ recoveryEmail: b.recoveryEmail ?? u.recovery_email, phone: b.phone ?? u.phone });
    if (rec.error) return fail(res, 400, rec.error);
    recoveryEmail = rec.recoveryEmail; phone = rec.phone;
  }
  const allowTags = ['everyone', 'following', 'nobody'].includes(b.allowTags) ? b.allowTags : u.allow_tags || 'everyone';
  if (b.hideAi !== undefined) run('UPDATE users SET hide_ai = ? WHERE id = ?', b.hideAi ? 1 : 0, u.id);
  if (b.lessPolitics !== undefined) run('UPDATE users SET less_politics = ? WHERE id = ?', b.lessPolitics ? 1 : 0, u.id);
  // Account type: people choose person, business or political themselves (moderators can correct it in Kring HQ).
  if (b.accountLabel !== undefined && u.account_label !== 'helper' && ['business', 'political', null, ''].includes(b.accountLabel)) run('UPDATE users SET account_label = ? WHERE id = ?', b.accountLabel || null, u.id);
  if (b.hideAi !== undefined || b.lessPolitics !== undefined) for (const k of [...rankCache.keys()]) if (k.endsWith(':' + u.id)) rankCache.delete(k);
  run('UPDATE users SET display_name = ?, bio = ?, username = ?, private = ?, lang = ?, country = ?, chrono_feed = ?, song = ?, recovery_email = ?, phone = ?, allow_tags = ? WHERE id = ?', displayName, bio, username, priv, lang, country, chrono, song, recoveryEmail, phone, allowTags, u.id);
  if (u.private && !priv) run("UPDATE follows SET status = 'accepted' WHERE followee_id = ? AND status = 'pending'", u.id);
  res.json({ ok: true });
});
// "Your interests": what the algorithm learned from your likes, saves, comments, reposts and watch time.
app.get('/api/me/interests', auth, (req, res) => {
  const i = algo.interests(req.user.id);
  res.json({ ...i, people: i.people.map((x) => ({ ...userOut(get('SELECT * FROM users WHERE id = ?', x.id)), score: x.score })).filter((x) => x.id),
    since: req.user.interests_reset || null, personalisedAds: !!req.user.consent_ads,
    categories: Object.keys(algo.CATEGORIES), picked: (() => { try { return JSON.parse(req.user.picked_interests || '[]'); } catch { return []; } })() });
});
// Tick or untick categories; they count in your For you page right away.
app.put('/api/me/interests/picked', auth, (req, res) => {
  const keys = [...new Set((Array.isArray(req.body?.picked) ? req.body.picked : []).filter((k) => algo.CATEGORIES[k]))].slice(0, 20);
  run('UPDATE users SET picked_interests = ? WHERE id = ?', JSON.stringify(keys), req.user.id);
  algo.forget(req.user.id); for (const k of [...rankCache.keys()]) if (k.endsWith(':' + req.user.id)) rankCache.delete(k);
  res.json({ ok: true, picked: keys });
});
app.delete('/api/me/interests', auth, (req, res) => {
  run('UPDATE users SET interests_reset = ? WHERE id = ?', now(), req.user.id);
  algo.forget(req.user.id);
  for (const k of [...rankCache.keys()]) if (k.endsWith(':' + req.user.id)) rankCache.delete(k);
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
  run('UPDATE users SET pass_hash = ? WHERE id = ?', await bcrypt.hash(b.password, 10), req.user.id);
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
  removeFiles(...files.flatMap((f) => [f.media, f.thumb]), u?.avatar, u?.banner);
}

// ---------- uploads (photos/videos are resized in the browser; here we check and store them) ----------
// Small preview images ("frames") sent along by the app are what the AI looks at.
const framesOf = async (req, fallback) => {
  const out = [];
  for (const f of (req.files?.frames || []).slice(0, 4)) { if (f.size < 600 * 1024) { try { out.push(cleanJpeg(await f.arrayBuffer()).bytes); } catch {} } }
  if (!out.length && fallback && fallback.length < 1.5e6) out.push(fallback);
  return out;
};
async function storeJpeg(file) {
  const j = cleanJpeg(await file.arrayBuffer());
  return { ...j, media: await media.store(ENV, j.bytes, 'jpg') };
}
for (const kind of ['avatar', 'banner']) {
  app.post('/api/me/' + kind, auth, upload({ maxMb: 8, accept: /^image\/jpeg$/ }), async (req, res) => {
    if (!req.file) return fail(res, 400, 'no_file');
    let j;
    try { j = cleanJpeg(await req.file.arrayBuffer()); } catch { return fail(res, 400, 'bad_image'); }
    const c = await guard.checkImages(await framesOf(req, j.bytes));
    // Profile pictures and banners are seen everywhere, so anything the AI is unsure about is refused too.
    if (c.verdict !== 'ok') { team.log('guardian', 'refused ' + (kind === 'avatar' ? 'profile photo' : 'banner'), '@' + req.user.username, c.note); return fail(res, 400, 'image_not_allowed'); }
    const name = await media.store(ENV, j.bytes, 'jpg');
    const old = req.user[kind];
    run(`UPDATE users SET ${kind} = ? WHERE id = ?`, name, req.user.id);
    removeFiles(old);
    res.json({ [kind]: mediaUrl(name) });
  });
}
app.delete('/api/me/banner', auth, (req, res) => {
  removeFiles(req.user.banner);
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

app.post('/api/posts', auth, (req, res, next) => upload({ maxMb: hasPlus(req.user) ? 95 : 60 })(req, res, next), async (req, res) => {
  const f = req.file;
  if (!f) return fail(res, 400, 'no_file');
  if (limited('post:' + req.user.id, 30, 3600e3)) return fail(res, 429, 'too_many');
  if (team.shieldCheck(req.user.id, 'post')) return fail(res, 403, 'banned');
  const b = req.body || {};
  const isVideo = /^video\//.test(f.type);
  const kind = b.kind === 'moment' ? 'moment' : isVideo ? 'reel' : 'photo';
  const caption = clean(b.caption, 2200);
  let audience = ['public', 'followers', 'circle', 'album'].includes(b.audience) ? b.audience : 'public';
  let circleId = null, albumId = null;
  if (audience === 'circle') {
    const c = get('SELECT id FROM circles WHERE id = ? AND owner_id = ?', Number(b.circleId), req.user.id);
    if (!c) return fail(res, 400, 'bad_circle');
    circleId = c.id;
  }
  if (audience === 'album') {
    const a = get('SELECT a.id FROM albums a JOIN album_members m ON m.album_id = a.id WHERE a.id = ? AND m.user_id = ?', Number(b.albumId), req.user.id);
    if (!a) return fail(res, 400, 'bad_album');
    albumId = a.id;
  }
  const country = COUNTRY_CODES.has(String(b.country || '').toLowerCase()) ? String(b.country).toLowerCase() : null;
  let unlockAt = Number(b.unlockAt) || null;
  if (unlockAt && (unlockAt < now() + 60e3 || unlockAt > now() + 10 * 365 * DAY)) unlockAt = null;
  if (kind === 'moment') unlockAt = null;

  const st = cleanStickers(b.stickers, req.user);
  let tagList = []; try { tagList = (JSON.parse(b.tags || '[]') || []).slice(0, 20); } catch {}
  const tagged = tagList.map((n) => get('SELECT * FROM users WHERE username = ?', clean(n, 30).replace(/^@/, '').toLowerCase())).filter(Boolean);
  const capCheck = caption || st.words ? await guard.checkText([caption, st.words].filter(Boolean).join('\n')) : { verdict: 'ok' };
  if (capCheck.verdict === 'block') return fail(res, 400, 'text_not_allowed');
  let music = null;
  try { music = b.music ? await withPreview(cleanMusic(JSON.parse(b.music))) : null; } catch { music = null; }
  if (music && music.type === 'sound') music.keep = b.keepOriginal === '1';
  const aiGenerated = b.aiGenerated === '1' || req.user.is_ai ? 1 : 0;

  let out;
  try {
    if (isVideo) {
      let buf = await f.arrayBuffer();
      const ext = videoExt(buf);
      if (!ext) return fail(res, 400, 'bad_video');
      if (ext === 'mp4') buf = stripMp4Meta(buf);
      const duration = Math.max(0, Math.min(600, Number(b.duration) || 0));
      if (duration > (hasPlus(req.user) ? 180 : 90) + 1) return fail(res, 400, 'video_too_long');
      let thumb = null, tw = Number(b.width) || null, th = Number(b.height) || null;
      if (req.files.thumb?.[0]) { const tj = cleanJpeg(await req.files.thumb[0].arrayBuffer()); thumb = await media.store(ENV, tj.bytes, 'jpg'); tw = tw || tj.width; th = th || tj.height; }
      out = { media: await media.store(ENV, buf, ext), thumb, width: tw, height: th, duration, frames: await framesOf(req, null) };
    } else {
      const j = await storeJpeg(f);
      out = { media: j.media, width: j.width, height: j.height, frames: await framesOf(req, j.bytes) };
    }
  } catch { return fail(res, 400, isVideo ? 'bad_video' : 'bad_image'); }

  const r = run(`INSERT INTO posts (user_id, kind, caption, is_video, country, audience, circle_id, album_id, unlock_at, status, music, ai_generated, media, thumb, width, height, duration, stickers, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'processing', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, req.user.id, kind, caption, isVideo ? 1 : 0, country, audience, circleId, albumId, unlockAt,
    music ? JSON.stringify(music) : null, aiGenerated, out.media, out.thumb || null, out.width, out.height, out.duration || null, st.list.length ? JSON.stringify(st.list) : null, now());
  const postId = Number(r.lastInsertRowid);
  indexTags(postId, caption);
  // Spin editor: trim and speed are kept as settings (the video file itself stays untouched).
  if (isVideo && b.edit) { try { const e = JSON.parse(b.edit), st = Math.max(0, Number(e.start) || 0), en = Number(e.end) || 0, sp = [0.5, 1, 1.5, 2].includes(Number(e.speed)) ? Number(e.speed) : 1;
    if (st > 0 || en > 0 || sp !== 1) run('UPDATE posts SET edit = ? WHERE id = ?', JSON.stringify({ start: Math.round(st * 10) / 10, end: en > st ? Math.round(en * 10) / 10 : 0, speed: sp }), postId); } catch {} }
  tagUsers({ id: postId }, req.user, [...tagged, ...st.mentions]);
  if (kind === 'moment' && b.viewOnce === '1') run('UPDATE posts SET view_once = 1 WHERE id = ?', postId);
  const duo = b.duoId ? get("SELECT * FROM duos WHERE id = ? AND status = 'active' AND (user_a = ? OR user_b = ?)", Number(b.duoId), req.user.id, req.user.id) : null;
  if (duo && kind !== 'moment') { run('UPDATE posts SET duo_id = ? WHERE id = ?', duo.id, postId); const other = duo.user_a === req.user.id ? duo.user_b : duo.user_a; notify(other, req.user.id, 'duo_post', postId, duo.name); }
  const img = await guard.checkImages(out.frames, caption);
  // AI labels: AI-made content and politics (shown on the post; AI-made posts are shown less on For you).
  run('UPDATE posts SET ai_detected = ?, political = ? WHERE id = ?', img.ai ?? null, img.political >= 0.7 ? 1 : 0, postId);
  if (img.political >= 0.7 && !req.user.account_label && get("SELECT COUNT(*) n FROM (SELECT political FROM posts WHERE user_id = ? ORDER BY id DESC LIMIT 10) WHERE political = 1", req.user.id).n >= 5) {
    run("UPDATE users SET account_label = 'political' WHERE id = ?", req.user.id); team.log('guardian', 'labelled account political', '@' + req.user.username, '5 of the last 10 posts are political');
  }
  await applyGuardian(postId, [img, capCheck]);
  res.json({ post: postOut(req.user, get('SELECT * FROM posts WHERE id = ?', postId), req.user) });
});

app.delete('/api/posts/:id', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p) return fail(res, 404, 'not_found');
  if (p.user_id !== req.user.id && !isMod(req.user)) return fail(res, 403, 'forbidden');
  run('DELETE FROM posts WHERE id = ?', p.id);
  removeFiles(p.media, p.thumb);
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
// Reposts by people you follow (public posts only), newest first.
function followedReposts(viewer, since) {
  const rows = all(`SELECT p.*, r.user_id AS _rby, r.created_at AS _rat FROM reposts r JOIN posts p ON p.id = r.post_id
    WHERE r.user_id IN (SELECT followee_id FROM follows WHERE follower_id = ? AND status = 'accepted') AND r.created_at > ? AND p.user_id != ?
    ORDER BY r.created_at DESC LIMIT 150`, viewer.id, since, viewer.id);
  const seen = new Set(), out = [];
  for (const p of rows) { if (seen.has(p.id) || !canSee(viewer, p) || isLocked(viewer, p)) continue; seen.add(p.id); out.push(p); }
  return out;
}
const repostedByOut = (p) => (p._rby ? userOut(get('SELECT * FROM users WHERE id = ?', p._rby)) : null);
app.get('/api/feed', auth, (req, res) => {
  const me = req.user.id;
  // "For you": the algorithm picks from everything public on Kring, also from people you don't follow.
  if (req.query.tab === 'foryou') {
    const offset = Math.max(0, Number(String(req.query.before || '').replace(/^o/, '')) || 0);
    const list = cachedRank('foryou:' + me, offset === 0, () => {
      const rows = all(`SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id WHERE p.kind IN ('photo','reel') AND p.status = 'ready' AND p.audience = 'public' AND u.private = 0
        AND p.user_id != ? AND p.album_id IS NULL AND p.created_at > ? ORDER BY p.created_at DESC LIMIT 500`, me, now() - 45 * DAY);
      const extra = algo.extraCandidates(me, rows, now() - 14 * DAY).filter((p) => !get('SELECT private FROM users WHERE id = ?', p.user_id)?.private);
      return algo.rank(me, rows.concat(extra).filter((p) => canSee(req.user, p) && !isLocked(req.user, p)));
    });
    const slice = list.slice(offset, offset + PAGE);
    const posts = slice.map((p) => ({ ...postOut(req.user, p), suggested: p.user_id !== me && !follows(me, p.user_id) }));
    return res.json({ posts, ads: pickAds(req.user, 'feed', Math.floor(posts.length / 5)), next: offset + PAGE < list.length ? 'o' + (offset + PAGE) : null });
  }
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
  const have = new Set(followed.map((p) => p.id));
  for (const p of followedReposts(req.user, now() - 14 * DAY)) if (!have.has(p.id)) { have.add(p.id); followed.push(p); }
  const merged = cachedRank('feed:' + me, offset === 0, () => {
    const a = algo.rank(me, followed, { followingFeed: true }), sg = algo.rank(me, suggested.filter((p) => !have.has(p.id)));
    const m = []; let si = 0;
    a.forEach((p, k) => { m.push(p); if ((k + 1) % 4 === 0 && sg[si]) m.push({ ...sg[si++], _suggested: true }); });
    while (si < sg.length) m.push({ ...sg[si++], _suggested: true });
    return m;
  });
  const slice = merged.slice(offset, offset + PAGE);
  const posts = slice.map((p) => ({ ...postOut(req.user, p), suggested: !!p._suggested, repostedBy: repostedByOut(p) }));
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
  const rows = all(`SELECT c.*, u.username, u.display_name, u.avatar, u.verified, u.verified_label, u.plus_until, u.role, u.is_ai,
      (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = c.id) likes,
      (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = ?) liked,
      (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = ?) creator_liked
    FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ? AND (c.status = 'visible' OR c.user_id = ?) ORDER BY c.created_at ASC LIMIT 500`, req.user.id, p.user_id, p.id, req.user.id);
  res.json({ comments: rows.filter((c) => !blockedEither(req.user.id, c.user_id)).map((c) => ({
    id: c.id, text: c.text, createdAt: c.created_at, hidden: c.status !== 'visible', parentId: c.parent_id || null, likes: c.likes, liked: !!c.liked, creatorLiked: !!c.creator_liked && c.user_id !== p.user_id, byAuthor: c.user_id === p.user_id,
    user: userOut({ id: c.user_id, username: c.username, display_name: c.display_name, avatar: c.avatar, verified: c.verified, verified_label: c.verified_label, plus_until: c.plus_until, role: c.role, is_ai: c.is_ai }),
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
  let parent = req.body?.parentId ? get('SELECT id, user_id, parent_id FROM comments WHERE id = ? AND post_id = ?', Number(req.body.parentId), p.id) : null;
  if (parent && parent.parent_id) parent = get('SELECT id, user_id, parent_id FROM comments WHERE id = ?', parent.parent_id) || parent; // replies stay one level deep
  const r = run("INSERT INTO comments (post_id, user_id, text, status, parent_id, created_at) VALUES (?, ?, ?, 'visible', ?, ?)", p.id, req.user.id, text, parent ? parent.id : null, now());
  const cid = Number(r.lastInsertRowid);
  if (parent && parent.user_id !== p.user_id) notify(parent.user_id, req.user.id, 'reply', p.id, text.slice(0, 120));
  if (c.verdict === 'review') {
    const rr = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('comment', ?, ?, 'ai', 'guardian', 'Flagged by AI Guardian', ?, 'open', ?)`, cid, req.user.id, c.note, now());
    queueReport(Number(rr.lastInsertRowid));
  }
  notify(p.user_id, req.user.id, 'comment', p.id, text.slice(0, 120));
  for (const n of [...new Set((text.match(/@([a-z0-9._]{3,30})/gi) || []).map((m) => m.slice(1).toLowerCase()))].slice(0, 5)) {
    const mu = get('SELECT * FROM users WHERE username = ?', n);
    if (mu && mu.id !== p.user_id && (!parent || mu.id !== parent.user_id) && canTag(req.user, mu)) notify(mu.id, req.user.id, 'mention_comment', p.id, text.slice(0, 120));
  }
  res.json({ ok: true, id: cid });
});
app.post('/api/comments/:id/like', auth, (req, res) => {
  const c = get("SELECT * FROM comments WHERE id = ? AND status = 'visible'", Number(req.params.id));
  const p = c && get('SELECT * FROM posts WHERE id = ?', c.post_id);
  if (!c || !p || !canSee(req.user, p) || blockedEither(req.user.id, c.user_id)) return fail(res, 404, 'not_found');
  const r = run('INSERT OR IGNORE INTO comment_likes (user_id, comment_id, created_at) VALUES (?, ?, ?)', req.user.id, c.id, now());
  if (r.changes && !get("SELECT 1 x FROM notifications WHERE user_id = ? AND actor_id = ? AND type = 'comment_like' AND text = ?", c.user_id, req.user.id, String(c.id))) notify(c.user_id, req.user.id, 'comment_like', p.id, String(c.id));
  res.json({ likes: get('SELECT COUNT(*) n FROM comment_likes WHERE comment_id = ?', c.id).n });
});
app.delete('/api/comments/:id/like', auth, (req, res) => {
  run('DELETE FROM comment_likes WHERE user_id = ? AND comment_id = ?', req.user.id, Number(req.params.id));
  res.json({ likes: get('SELECT COUNT(*) n FROM comment_likes WHERE comment_id = ?', Number(req.params.id)).n });
});
// Reposts: share someone's public post with your own followers.
app.post('/api/posts/:id/repost', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const author = get('SELECT * FROM users WHERE id = ?', p.user_id);
  if (p.user_id === req.user.id || p.audience !== 'public' || p.kind === 'moment' || p.album_id || author.private) return fail(res, 400, 'cannot_repost');
  if (team.shieldCheck(req.user.id, 'follow')) return fail(res, 403, 'banned');
  const r = run('INSERT OR IGNORE INTO reposts (user_id, post_id, created_at) VALUES (?, ?, ?)', req.user.id, p.id, now());
  if (r.changes) notify(p.user_id, req.user.id, 'repost', p.id);
  res.json({ reposts: get('SELECT COUNT(*) n FROM reposts WHERE post_id = ?', p.id).n, reposted: true });
});
app.delete('/api/posts/:id/repost', auth, (req, res) => {
  run('DELETE FROM reposts WHERE user_id = ? AND post_id = ?', req.user.id, Number(req.params.id));
  res.json({ reposts: get('SELECT COUNT(*) n FROM reposts WHERE post_id = ?', Number(req.params.id)).n, reposted: false });
});
app.get('/api/users/:id/reposts', auth, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u || (u.private && u.id !== req.user.id && !follows(req.user.id, u.id) && !isMod(req.user))) return res.json({ posts: [] });
  const rows = all('SELECT p.* FROM reposts r JOIN posts p ON p.id = r.post_id WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 200', u.id);
  res.json({ posts: rows.filter((p) => canSee(req.user, p) && !isLocked(req.user, p)).map((p) => postOut(req.user, p)) });
});
app.post('/api/posts/:id/vote', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const poll = stickersOut(req.user, p).find((s) => s.type === 'poll');
  const opt = Number(req.body?.option);
  if (!poll || !(opt >= 0 && opt < poll.options.length)) return fail(res, 400, 'bad_request');
  run('INSERT INTO poll_votes (post_id, user_id, option, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, user_id) DO UPDATE SET option = excluded.option', p.id, req.user.id, opt, now());
  res.json({ poll: stickersOut(req.user, p).find((s) => s.type === 'poll') });
});
app.get('/api/users/:id/tagged', auth, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u || (u.private && u.id !== req.user.id && !follows(req.user.id, u.id) && !isMod(req.user))) return res.json({ posts: [] });
  const rows = all("SELECT p.* FROM post_tags t JOIN posts p ON p.id = t.post_id WHERE t.user_id = ? AND p.kind != 'moment' ORDER BY p.created_at DESC LIMIT 200", u.id);
  res.json({ posts: rows.filter((p) => canSee(req.user, p) && !isLocked(req.user, p)).map((p) => postOut(req.user, p)) });
});
// Remove yourself from a post you were tagged in.
app.delete('/api/posts/:id/tag', auth, (req, res) => { run('DELETE FROM post_tags WHERE post_id = ? AND user_id = ?', Number(req.params.id), req.user.id); res.json({ ok: true }); });
// ---------- story views, view-once and screenshots ----------
app.post('/api/posts/:id/seen', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p || p.user_id === req.user.id || !canSee(req.user, p)) return res.json({ ok: true });
  run('INSERT OR IGNORE INTO story_views (post_id, user_id, at) VALUES (?, ?, ?)', p.id, req.user.id, now());
  res.json({ ok: true });
});
// Story stickers people react to: questions, sliders and countdowns.
app.post('/api/posts/:id/answer', auth, async (req, res) => {
  const p = postFor(req, res); if (!p) return;
  if (!stickersOut(req.user, p).some((s) => s.type === 'ask') || p.user_id === req.user.id) return fail(res, 400, 'bad_request');
  const text = clean(req.body?.text, 200); if (!text) return fail(res, 400, 'empty');
  if (limited('answer:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'too_many');
  const c = await guard.checkText(text); if (c.verdict === 'block') return fail(res, 400, 'text_not_allowed');
  run('INSERT INTO story_answers (post_id, user_id, text, created_at) VALUES (?, ?, ?, ?)', p.id, req.user.id, text, now());
  notify(p.user_id, req.user.id, 'story_answer', p.id, text.slice(0, 80));
  res.json({ ok: true });
});
app.post('/api/posts/:id/slide', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  if (!stickersOut(req.user, p).some((s) => s.type === 'slider')) return fail(res, 400, 'bad_request');
  run('INSERT INTO slider_votes (post_id, user_id, value) VALUES (?, ?, ?) ON CONFLICT(post_id, user_id) DO UPDATE SET value = excluded.value', p.id, req.user.id, Math.round(num(req.body?.value, 0, 100, 50)));
  res.json({ slider: stickersOut(req.user, p).find((s) => s.type === 'slider') });
});
app.post('/api/posts/:id/remind', auth, (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const cd = stickersOut(req.user, p).find((s) => s.type === 'countdown'); if (!cd) return fail(res, 400, 'bad_request');
  if (get('SELECT 1 x FROM countdown_reminders WHERE post_id = ? AND user_id = ?', p.id, req.user.id)) run('DELETE FROM countdown_reminders WHERE post_id = ? AND user_id = ?', p.id, req.user.id);
  else run('INSERT INTO countdown_reminders (post_id, user_id, owner_id, title, at) VALUES (?, ?, ?, ?, ?)', p.id, req.user.id, p.user_id, cd.q, cd.at);
  res.json({ reminded: !!get('SELECT 1 x FROM countdown_reminders WHERE post_id = ? AND user_id = ?', p.id, req.user.id) });
});
app.get('/api/posts/:id/answers', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id); if (!p) return fail(res, 404, 'not_found');
  res.json({ answers: all('SELECT a.*, u.username, u.display_name, u.avatar, u.verified FROM story_answers a JOIN users u ON u.id = a.user_id WHERE a.post_id = ? ORDER BY a.id DESC LIMIT 300', p.id)
    .map((a) => ({ id: a.id, text: a.text, createdAt: a.created_at, user: userOut(get('SELECT * FROM users WHERE id = ?', a.user_id)) })) });
});
app.get('/api/posts/:id/viewers', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!p) return fail(res, 404, 'not_found');
  // Who saw it, and what they did: liked, reacted/replied (messages with this story), voted, answered, took a screenshot.
  const liked = new Set(all('SELECT user_id FROM likes WHERE post_id = ?', p.id).map((r) => r.user_id));
  const replies = new Map(); for (const m of all('SELECT from_id, text FROM messages WHERE post_id = ? AND to_id = ? ORDER BY id', p.id, req.user.id)) replies.set(m.from_id, m.text);
  const voted = new Set([...all('SELECT user_id FROM poll_votes WHERE post_id = ?', p.id), ...all('SELECT user_id FROM slider_votes WHERE post_id = ?', p.id)].map((r) => r.user_id));
  const viewers = all('SELECT u.*, v.at, v.screenshot FROM story_views v JOIN users u ON u.id = v.user_id WHERE v.post_id = ? ORDER BY v.at DESC LIMIT 500', p.id)
    .map((u) => ({ ...userOut(u), at: u.at, screenshot: !!u.screenshot, liked: liked.has(u.id), reply: replies.get(u.id) || null, voted: voted.has(u.id), follows: follows(u.id, req.user.id) }));
  // People who interacted first (like Instagram), then the rest, newest first.
  viewers.sort((x, y) => (Number(!!(y.liked || y.reply)) - Number(!!(x.liked || x.reply))) || y.at - x.at);
  res.json({ viewers, total: viewers.length, likes: liked.size, replies: replies.size, screenshots: viewers.filter((v) => v.screenshot).length });
});
// Screenshot alerts: only possible where the device tells us (computer keyboards); phones don't tell websites.
app.post('/api/posts/:id/screenshot', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ?', Number(req.params.id));
  if (!p || p.user_id === req.user.id) return res.json({ ok: true });
  if (limited('shot:' + req.user.id + ':' + p.id, 1, DAY)) return res.json({ ok: true });
  run('INSERT INTO story_views (post_id, user_id, at, screenshot) VALUES (?, ?, ?, 1) ON CONFLICT(post_id, user_id) DO UPDATE SET screenshot = 1', p.id, req.user.id, now());
  notify(p.user_id, req.user.id, 'screenshot', p.id);
  res.json({ ok: true });
});
// ---------- highlights (saved stories on your profile) ----------
const hlOut = (h) => { const c = get('SELECT p.* FROM highlight_items i JOIN posts p ON p.id = i.post_id WHERE i.highlight_id = ? ORDER BY p.created_at DESC LIMIT 1', h.id); return { id: h.id, title: h.title, cover: c ? mediaUrl(c.is_video ? c.thumb : c.media) : null, count: get('SELECT COUNT(*) n FROM highlight_items WHERE highlight_id = ?', h.id).n }; };
app.get('/api/users/:id/highlights', auth, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u || (u.private && u.id !== req.user.id && !follows(req.user.id, u.id)) || blockedEither(req.user.id, u.id)) return res.json({ highlights: [] });
  res.json({ highlights: all('SELECT * FROM highlights WHERE user_id = ? ORDER BY created_at DESC', u.id).map(hlOut).filter((h) => h.count) });
});
app.get('/api/highlights/:id', auth, (req, res) => {
  const h = get('SELECT * FROM highlights WHERE id = ?', Number(req.params.id)); if (!h) return fail(res, 404, 'not_found');
  const owner = get('SELECT * FROM users WHERE id = ?', h.user_id);
  const items = all('SELECT p.* FROM highlight_items i JOIN posts p ON p.id = i.post_id WHERE i.highlight_id = ? ORDER BY p.created_at ASC', h.id).filter((p) => canSee(req.user, p, owner) && !p.view_once);
  res.json({ highlight: { id: h.id, title: h.title, mine: h.user_id === req.user.id }, user: userOut(owner), items: items.map((p) => postOut(req.user, p, owner)) });
});
app.get('/api/me/story-archive', auth, (req, res) => {
  res.json({ posts: all("SELECT * FROM posts WHERE user_id = ? AND kind = 'moment' AND status = 'ready' ORDER BY created_at DESC LIMIT 300", req.user.id).map((p) => postOut(req.user, p, req.user)) });
});
app.post('/api/highlights', auth, (req, res) => {
  const title = clean(req.body?.title, 30); const ids = (Array.isArray(req.body?.postIds) ? req.body.postIds : []).map(Number).slice(0, 100);
  if (!title || !ids.length) return fail(res, 400, 'bad_request');
  if (get('SELECT COUNT(*) n FROM highlights WHERE user_id = ?', req.user.id).n >= 50) return fail(res, 400, 'too_many');
  const id = tx(() => { const hid = run('INSERT INTO highlights (user_id, title, created_at) VALUES (?, ?, ?)', req.user.id, title, now()).lastInsertRowid;
    for (const pid of ids) if (get("SELECT 1 x FROM posts WHERE id = ? AND user_id = ? AND kind = 'moment'", pid, req.user.id)) run('INSERT OR IGNORE INTO highlight_items (highlight_id, post_id) VALUES (?, ?)', hid, pid); return hid; });
  res.json({ id });
});
app.delete('/api/highlights/:id', auth, (req, res) => { run('DELETE FROM highlights WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id); res.json({ ok: true }); });
app.delete('/api/highlights/:id/items/:pid', auth, (req, res) => {
  if (get('SELECT 1 x FROM highlights WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id)) run('DELETE FROM highlight_items WHERE highlight_id = ? AND post_id = ?', Number(req.params.id), Number(req.params.pid));
  res.json({ ok: true });
});
// ---------- status (24 hours): a line of text, an emoji, a song and/or a small photo ----------
const statusOut = (u) => { try { const s = JSON.parse(u.status || 'null'); if (!s || s.until < now()) return null; return { text: s.text, emoji: s.emoji, music: s.music ? parseMusic(JSON.stringify(s.music)) : null, photo: s.photo ? mediaUrl(s.photo) : null, until: s.until }; } catch { return null; } };
app.post('/api/me/status', auth, upload({ maxMb: 8, accept: /^image\/jpeg$/ }), async (req, res) => {
  const b = req.body || {};
  const text = clean(b.text, 60), emoji = clean(b.emoji, 8);
  let music = null; try { music = b.music ? await withPreview(cleanMusic(JSON.parse(b.music))) : null; } catch {}
  if (text) { const c = await guard.checkText(text); if (c.verdict === 'block') return fail(res, 400, 'text_not_allowed'); }
  let photo = null;
  if (req.file) { const j = cleanJpeg(await req.file.arrayBuffer()); const c = await guard.checkImages([j.bytes.length < 1.5e6 ? j.bytes : j.bytes.slice(0, 0)].filter((x) => x.length)); if (c.verdict === 'block') return fail(res, 400, 'image_not_allowed'); photo = await media.store(ENV, j.bytes, 'jpg'); }
  const old = statusOut(req.user); try { const o = JSON.parse(req.user.status || 'null'); if (o?.photo) removeFiles(o.photo); } catch {}
  if (!text && !emoji && !music && !photo) { run('UPDATE users SET status = NULL WHERE id = ?', req.user.id); return res.json({ status: null }); }
  run('UPDATE users SET status = ? WHERE id = ?', JSON.stringify({ text, emoji, music, photo, until: now() + DAY }), req.user.id);
  res.json({ status: statusOut(get('SELECT * FROM users WHERE id = ?', req.user.id)) });
});
// ---------- duo profiles: a shared profile for two friends (both must accept) ----------
const duoOut = (d) => { if (!d) return null; const a = get('SELECT * FROM users WHERE id = ?', d.user_a), b = get('SELECT * FROM users WHERE id = ?', d.user_b); return { id: d.id, handle: d.handle, name: d.name, bio: d.bio, status: d.status, members: [userOut(a), userOut(b)] }; };
app.get('/api/me/duos', auth, (req, res) => res.json({ duos: all('SELECT * FROM duos WHERE user_a = ? OR user_b = ? ORDER BY created_at DESC', req.user.id, req.user.id).map((d) => ({ ...duoOut(d), invitedMe: d.user_b === req.user.id && d.status === 'pending' })) }));
app.post('/api/duos', auth, async (req, res) => {
  const b = req.body || {};
  const partner = get('SELECT * FROM users WHERE username = ?', clean(b.partner, 30).replace(/^@/, '').toLowerCase());
  const handle = clean(b.handle, 30).toLowerCase(), name = clean(b.name, 50);
  if (!partner || partner.id === req.user.id || blockedEither(req.user.id, partner.id) || partner.is_ai) return fail(res, 400, 'duo_partner');
  if (!/^[a-z0-9._]{3,30}$/.test(handle)) return fail(res, 400, 'bad_username');
  { const np = await checkName(handle, clean(req.body?.name, 50) || handle, '', req.user); if (np) return fail(res, 400, np); }
  if (get('SELECT 1 x FROM duos WHERE handle = ?', handle) || get('SELECT 1 x FROM users WHERE username = ?', handle)) return fail(res, 409, 'username_taken');
  if (get('SELECT COUNT(*) n FROM duos WHERE user_a = ? OR user_b = ?', req.user.id, req.user.id).n >= 5) return fail(res, 400, 'too_many');
  const c = await guard.checkText(`${handle.replace(/[._]+/g, ' ')}. ${name}`); if (c.verdict !== 'ok') return fail(res, 400, 'name_not_allowed');
  const id = run('INSERT INTO duos (handle, name, user_a, user_b, status, created_at) VALUES (?, ?, ?, ?, ?, ?)', handle, name || handle, req.user.id, partner.id, 'pending', now()).lastInsertRowid;
  notify(partner.id, req.user.id, 'duo_invite', null, name || handle);
  res.json({ id });
});
app.post('/api/duos/:id/:action', auth, (req, res) => {
  const d = get('SELECT * FROM duos WHERE id = ?', Number(req.params.id));
  if (!d || (d.user_a !== req.user.id && d.user_b !== req.user.id)) return fail(res, 404, 'not_found');
  if (req.params.action === 'accept' && d.user_b === req.user.id && d.status === 'pending') { run("UPDATE duos SET status = 'active' WHERE id = ?", d.id); notify(d.user_a, req.user.id, 'duo_accepted', null, d.name); }
  else if (req.params.action === 'bio' && d.status === 'active') run('UPDATE duos SET bio = ? WHERE id = ?', clean(req.body?.bio, 160), d.id);
  else { run('UPDATE posts SET duo_id = NULL WHERE duo_id = ?', d.id); run('DELETE FROM duos WHERE id = ?', d.id); }
  res.json({ ok: true });
});
app.get('/api/duos/:handle', auth, (req, res) => {
  const d = get("SELECT * FROM duos WHERE handle = ? AND status = 'active'", String(req.params.handle).toLowerCase());
  if (!d || blockedEither(req.user.id, d.user_a) || blockedEither(req.user.id, d.user_b)) return fail(res, 404, 'not_found');
  const posts = all('SELECT * FROM posts WHERE duo_id = ? ORDER BY created_at DESC LIMIT 200', d.id).filter((p) => canSee(req.user, p));
  res.json({ duo: duoOut(d), posts: posts.map((p) => postOut(req.user, p)), mine: d.user_a === req.user.id || d.user_b === req.user.id });
});
// ---------- security: two-step login and active sessions ----------
app.post('/api/me/2fa/setup', auth, (req, res) => {
  const secret = b32enc(crypto.randomBytes(20)); temp.set('totp:' + req.user.id, secret, 15 * 60e3);
  res.json({ secret, uri: `otpauth://totp/Kring:${encodeURIComponent(req.user.username)}?secret=${secret}&issuer=Kring&digits=6&period=30` });
});
app.post('/api/me/2fa/enable', auth, (req, res) => {
  const secret = temp.get('totp:' + req.user.id);
  if (!secret || !totpOk(secret, req.body?.code)) return fail(res, 400, 'wrong_2fa');
  run('UPDATE users SET totp_secret = ?, totp_on = 1 WHERE id = ?', secret, req.user.id); temp.del('totp:' + req.user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', req.user.id, sha(cookie(req, 'kring_sid') || ''));
  res.json({ ok: true });
});
app.post('/api/me/2fa/disable', auth, async (req, res) => {
  if (!(await bcrypt.compare(String(req.body?.password || ''), req.user.pass_hash)) || !totpOk(req.user.totp_secret, req.body?.code)) return fail(res, 401, 'wrong_password');
  run('UPDATE users SET totp_secret = NULL, totp_on = 0 WHERE id = ?', req.user.id); res.json({ ok: true });
});
app.get('/api/me/sessions', auth, (req, res) => {
  const cur = sha(cookie(req, 'kring_sid') || '');
  res.json({ sessions: all('SELECT token_hash, created_at, ua, country FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC', req.user.id, now()).map((x) => ({ id: x.token_hash.slice(0, 12), device: x.ua || 'Device', createdAt: x.created_at, current: x.token_hash === cur })) });
});
app.delete('/api/me/sessions', auth, (req, res) => { run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', req.user.id, sha(cookie(req, 'kring_sid') || '')); res.json({ ok: true }); });
app.get('/api/push/key', auth, async (req, res) => res.json({ key: (await vapidKeys()).pub }));
app.post('/api/push/subscribe', auth, (req, res) => {
  const ep = String(req.body?.endpoint || '');
  if (!PUSH_HOSTS.test(ep) || ep.length > 800) return fail(res, 400, 'bad_request');
  run('INSERT INTO push_subs (endpoint, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id', ep, req.user.id, now());
  res.json({ ok: true });
});
app.delete('/api/push/subscribe', auth, (req, res) => { run('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', String(req.body?.endpoint || ''), req.user.id); res.json({ ok: true }); });
// What the phone shows after an (empty) push.
const PUSH_TEXT = {
  en: { like: '{u} liked your post', invite_joined: '{u} joined Kring with your invite', story_answer: '{u} answered your story: {t}', story_share: '{u} shared your post in their story', featured: '⭐ Your post is featured today on Kring!', group_added: '{u} added you to the group “{t}”', streak_risk: 'Your 🔥 streak with {u} ends tonight – send a message!', challenge: 'Today’s challenge: show your #{t} 📸 Post something and join in!', staff_2fa: 'Mods must turn on two-step verification to keep using Kring HQ', countdown: 'Countdown finished: {t}', comment: '{u} commented: {t}', reply: '{u} replied: {t}', follow: '{u} started following you', follow_request: '{u} wants to follow you', tagged: '{u} tagged you', repost: '{u} reposted your post', mention: '{u} mentioned you', mention_comment: '{u} mentioned you: {t}', comment_like: '{u} liked your comment', screenshot: '{u} took a screenshot of your story', duo_invite: '{u} invited you to a duo profile', message: 'New message from {u}', new_login: 'New login on your account: {t}', other: 'You have something new on Kring' },
  nl: { like: '{u} vindt je post leuk', invite_joined: '{u} heeft zich aangemeld via jouw uitnodiging', story_answer: '{u} reageerde op je story: {t}', story_share: '{u} deelde je post in zijn of haar story', featured: '⭐ Je post staat vandaag in Uitgelicht op Kring!', group_added: '{u} heeft je toegevoegd aan de groep “{t}”', streak_risk: 'Je 🔥 streak met {u} stopt vannacht – stuur een bericht!', challenge: 'Uitdaging van vandaag: laat je #{t} zien 📸 Plaats iets en doe mee!', staff_2fa: 'Mods moeten tweestapsverificatie aanzetten om Kring HQ te blijven gebruiken', countdown: 'Aftellen is klaar: {t}', comment: '{u} reageerde: {t}', reply: '{u} antwoordde: {t}', follow: '{u} volgt je nu', follow_request: '{u} wil je volgen', tagged: '{u} heeft je getagd', repost: '{u} heeft je post herplaatst', mention: '{u} noemde je', mention_comment: '{u} noemde je: {t}', comment_like: '{u} vindt je reactie leuk', screenshot: '{u} maakte een screenshot van je story', duo_invite: '{u} nodigt je uit voor een duo-profiel', message: 'Nieuw bericht van {u}', new_login: 'Nieuwe inlog op je account: {t}', other: 'Je hebt iets nieuws op Kring' },
};
app.get('/api/push/latest', auth, (req, res) => {
  const L = PUSH_TEXT[req.user.lang] || PUSH_TEXT.en;
  const fill = (s, u, t) => s.replace('{u}', u ? '@' + u : 'Kring').replace('{t}', String(t || '').slice(0, 80));
  // With several accounts on this phone, show the newest news of any of them (title says which account).
  const ids = [...new Set([req.user.id, ...deviceAccounts(req).map((a) => a.userId)])];
  let best = null;
  for (const id of ids) {
    const n = get('SELECT n.*, u.username FROM notifications n LEFT JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? AND n.read = 0 ORDER BY n.id DESC LIMIT 1', id);
    const m = get('SELECT m.*, u.username FROM messages m JOIN users u ON u.id = m.from_id WHERE m.to_id = ? AND m.read = 0 ORDER BY m.id DESC LIMIT 1', id);
    for (const [kind, x] of [['n', n], ['m', m]]) if (x && (!best || x.created_at > best.x.created_at)) best = { kind, x, id };
  }
  const who = best && ids.length > 1 ? get('SELECT username FROM users WHERE id = ?', best.id)?.username : null;
  const title = who ? 'Kring · @' + who : 'Kring';
  if (!best) return res.json({ title: 'Kring', body: L.other, url: '/#/notifications', tag: 'kring' });
  const { kind, x } = best;
  if (kind === 'm') return res.json({ title, body: fill(L.message, x.username), url: '/#/messages/' + x.from_id, tag: 'dm-' + x.from_id, userId: best.id });
  res.json({ title, body: fill(L[x.type] || L.other, x.username, x.text), url: x.post_id ? '/#/p/' + x.post_id : '/#/notifications', tag: 'n-' + x.id, userId: best.id });
});
app.get('/api/tag-search', auth, (req, res) => {
  const q = clean(req.query.q, 30).replace(/^@/, '').replace(/[%_]/g, '').toLowerCase();
  if (!q) return res.json({ users: [] });
  const rows = all('SELECT * FROM users WHERE (username LIKE ? OR display_name LIKE ?) AND id != ? LIMIT 20', q + '%', '%' + q + '%', req.user.id);
  res.json({ users: rows.map((u) => ({ ...userOut(u), canTag: canTag(req.user, u) })) });
});
// ---------- stickers: place and weather (Open-Meteo + OpenStreetMap, both European; coordinates are never stored) ----------
app.get('/api/geo/here', auth, async (req, res) => {
  if (limited('geo:' + req.user.id, 60, 3600e3)) return fail(res, 429, 'too_many');
  const lat = Math.round(num(req.query.lat, -90, 90, NaN) * 100) / 100, lon = Math.round(num(req.query.lon, -180, 180, NaN) * 100) / 100;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fail(res, 400, 'bad_request');
  const [w, pl] = await Promise.all([
    fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`).catch(() => null),
    fetchJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=${encodeURIComponent(req.user.lang || 'en')}&lat=${lat}&lon=${lon}`, { headers: { 'user-agent': 'Kring/1.0 (story stickers)' } }).catch(() => null),
  ]);
  const a = pl?.address || {};
  res.json({ weather: w?.current ? { temp: Math.round(w.current.temperature_2m), code: w.current.weather_code } : null,
    place: pl ? { name: a.city || a.town || a.village || a.municipality || a.county || pl.name || '', region: a.state || '', country: String(a.country_code || '').toLowerCase() } : null });
});
app.get('/api/geo/search', auth, async (req, res) => {
  if (limited('geos:' + req.user.id, 120, 3600e3)) return fail(res, 429, 'too_many');
  const q = clean(req.query.q, 60); if (q.length < 2) return res.json({ places: [] });
  try {
    const j = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?count=8&language=${encodeURIComponent(req.user.lang || 'en')}&name=${encodeURIComponent(q)}`);
    res.json({ places: (j.results || []).map((r) => ({ name: r.name, region: r.admin1 || '', country: String(r.country_code || '').toLowerCase(), lat: r.latitude, lon: r.longitude })) });
  } catch { res.json({ places: [] }); }
});
app.get('/api/geo/weather', auth, async (req, res) => {
  const lat = Math.round(num(req.query.lat, -90, 90, NaN) * 100) / 100, lon = Math.round(num(req.query.lon, -180, 180, NaN) * 100) / 100;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return fail(res, 400, 'bad_request');
  const w = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`).catch(() => null);
  res.json({ weather: w?.current ? { temp: Math.round(w.current.temperature_2m), code: w.current.weather_code } : null });
});
app.delete('/api/comments/:id', auth, (req, res) => {
  const c = get('SELECT c.*, p.user_id AS post_owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?', Number(req.params.id));
  if (!c) return fail(res, 404, 'not_found');
  if (c.user_id !== req.user.id && c.post_owner !== req.user.id && !isMod(req.user)) return fail(res, 403, 'forbidden');
  run('DELETE FROM comments WHERE id = ?', c.id);
  res.json({ ok: true });
});

// ---------- users, follows, blocks, search ----------
// ---------- hashtags ----------
const normTag = (t) => String(t || '').toLowerCase().replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 40);
function indexTags(postId, caption, at) { for (const tg of algo.tagsOf(caption)) run('INSERT OR IGNORE INTO hashtags (post_id, tag, created_at) VALUES (?, ?, ?)', postId, tg, at || now()); }
function indexNewTags() {
  const from = Number(meta.get('tags_max_id') || 0);
  const rows = all("SELECT id, caption, created_at FROM posts WHERE id > ? AND caption LIKE '%#%' ORDER BY id LIMIT 2000", from);
  for (const p of rows) indexTags(p.id, p.caption, p.created_at);
  const max = get('SELECT MAX(id) m FROM posts')?.m || from; if (rows.length < 2000) meta.set('tags_max_id', max); else meta.set('tags_max_id', rows.at(-1).id);
}
app.get('/api/tags/trending', auth, (req, res) => {
  indexNewTags();
  res.json({ tags: all("SELECT h.tag, COUNT(*) n FROM hashtags h JOIN posts p ON p.id = h.post_id WHERE h.created_at > ? AND p.audience = 'public' AND p.status = 'ready' GROUP BY h.tag ORDER BY n DESC LIMIT 20", now() - 7 * DAY).map((r) => ({ tag: r.tag, count: r.n })) });
});
app.get('/api/tags/search', auth, (req, res) => {
  const q = normTag(req.query.q); if (!q) return res.json({ tags: [] });
  indexNewTags();
  res.json({ tags: all('SELECT tag, COUNT(*) n FROM hashtags WHERE tag LIKE ? GROUP BY tag ORDER BY (tag = ?) DESC, n DESC LIMIT 15', q + '%', q).map((r) => ({ tag: r.tag, count: r.n })) });
});
app.get('/api/tags/:tag', auth, (req, res) => {
  const tag = normTag(req.params.tag); if (!tag) return fail(res, 404, 'not_found');
  indexNewTags();
  const sort = req.query.sort === 'recent' ? 'recent' : 'top';
  const rows = all(`SELECT p.* FROM hashtags h JOIN posts p ON p.id = h.post_id WHERE h.tag = ? AND p.status = 'ready' AND p.kind IN ('photo','reel') AND p.album_id IS NULL ORDER BY p.created_at DESC LIMIT 300`, tag)
    .filter((p) => canSee(req.user, p) && !isLocked(req.user, p));
  let list = rows;
  if (sort === 'top') {
    const sc = (p) => get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n + 3 * get("SELECT COUNT(*) n FROM comments WHERE post_id = ? AND status = 'visible'", p.id).n + 4 * get('SELECT COUNT(*) n FROM saves WHERE post_id = ?', p.id).n;
    list = rows.slice(0, 150).map((p) => ({ p, s: sc(p) / Math.pow(1 + (now() - p.created_at) / (3 * DAY), 0.5) })).sort((a, b) => b.s - a.s).map((x) => x.p);
  }
  res.json({ tag, count: get('SELECT COUNT(*) n FROM hashtags WHERE tag = ?', tag).n, following: !!get('SELECT 1 x FROM tag_follows WHERE user_id = ? AND tag = ?', req.user.id, tag),
    followers: get('SELECT COUNT(*) n FROM tag_follows WHERE tag = ?', tag).n, posts: list.slice(0, 60).map((p) => postOut(req.user, p)) });
});
app.post('/api/tags/:tag/follow', auth, (req, res) => {
  const tag = normTag(req.params.tag); if (!tag) return fail(res, 400, 'bad_request');
  if (get('SELECT COUNT(*) n FROM tag_follows WHERE user_id = ?', req.user.id).n >= 100) return fail(res, 400, 'too_many');
  run('INSERT OR IGNORE INTO tag_follows (user_id, tag, created_at) VALUES (?, ?, ?)', req.user.id, tag, now()); algo.forget(req.user.id);
  for (const k of [...rankCache.keys()]) if (k.endsWith(':' + req.user.id)) rankCache.delete(k);
  res.json({ following: true });
});
app.delete('/api/tags/:tag/follow', auth, (req, res) => {
  run('DELETE FROM tag_follows WHERE user_id = ? AND tag = ?', req.user.id, normTag(req.params.tag)); algo.forget(req.user.id);
  for (const k of [...rankCache.keys()]) if (k.endsWith(':' + req.user.id)) rankCache.delete(k);
  res.json({ following: false });
});
app.get('/api/me/tags', auth, (req, res) => res.json({ tags: all('SELECT tag FROM tag_follows WHERE user_id = ? ORDER BY created_at DESC', req.user.id).map((r) => r.tag) }));
app.get('/api/search', auth, (req, res) => {
  const q = clean(req.query.q, 40).replace(/^@/, '').replace(/[%_]/g, '');
  if (!q) return res.json({ users: [], tags: [] });
  const tq = normTag(q);
  const tags = tq ? all('SELECT tag, COUNT(*) n FROM hashtags WHERE tag LIKE ? GROUP BY tag ORDER BY (tag = ?) DESC, n DESC LIMIT 6', tq + '%', tq).map((r) => ({ tag: r.tag, count: r.n })) : [];
  const rows = all(`SELECT * FROM users WHERE (username LIKE ? OR display_name LIKE ?) AND (banned_until IS NULL OR banned_until < ?)
    ORDER BY verified DESC, (username = ?) DESC, length(username) LIMIT 25`, q + '%', '%' + q + '%', now(), q.toLowerCase());
  res.json({ users: rows.filter((u) => !blockedEither(req.user.id, u.id)).map(userOut), tags });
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
    duos: all("SELECT * FROM duos WHERE (user_a = ? OR user_b = ?) AND status = 'active'", u.id, u.id).map((d) => ({ handle: d.handle, name: d.name })),
    user: { ...userOut(u), status: statusOut(u), bio: u.bio, banner: mediaUrl(u.banner), song: parseMusic(u.song), private: !!u.private, banned: banned && (me || isMod(req.user)) ? true : undefined },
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
      AND (${ageOf(req.user.birthdate) >= 18 ? "u.birthdate <= date('now', '-18 years')" : '1 = 1'})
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
    messages: get('SELECT COUNT(*) n FROM messages WHERE to_id = ? AND read = 0', id).n + get('SELECT COUNT(*) n FROM chat_messages c JOIN chat_members m ON m.chat_id = c.chat_id AND m.user_id = ? WHERE c.id > m.last_read AND (c.from_id IS NULL OR c.from_id != ?) AND m.muted = 0', id, id).n,
    requests: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'pending'", id).n,
    admin: isMod(req.user) ? get("SELECT (SELECT COUNT(*) FROM reports WHERE status = 'open') + (SELECT COUNT(*) FROM appeals WHERE status = 'open') + (SELECT COUNT(*) FROM verify_requests WHERE status = 'open') n").n : 0,
  });
});

// ---------- direct messages ----------
function canMessage(me, other) {
  if (!other || other.id === me.id || blockedEither(me.id, other.id) || isBanned(other)) return false;
  // Users under 18 only get messages from adults they follow themselves (or from Kring staff).
  if (ageOf(other.birthdate) < 18 && ageOf(me.birthdate) >= 18 && me.role === 'user' && !follows(other.id, me.id)) return false;
  return !other.private || follows(other.id, me.id) || follows(me.id, other.id);
}
app.get('/api/conversations', auth, (req, res) => {
  const me = req.user.id;
  const rows = all(`SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other, MAX(created_at) AS last
    FROM messages WHERE from_id = ? OR to_id = ? GROUP BY other ORDER BY last DESC LIMIT 100`, me, me, me);
  res.json({ conversations: rows.map((r) => {
    const u = get('SELECT * FROM users WHERE id = ?', r.other);
    if (!u || blockedEither(me, u.id)) return null;
    const m = get('SELECT text, from_id, created_at, post_id FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 1', me, u.id, u.id, me);
    const st = streakOf(me, u.id);
    return { user: userOut(u), streak: st.days, streakRisk: st.atRisk, last: m.text ? m.text.slice(0, 80) : m.post_id ? '📷 Post' : '', lastMine: m.from_id === me, at: m.created_at,
      unread: get('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND to_id = ? AND read = 0', u.id, me).n };
  }).filter(Boolean) });
});
app.get('/api/messages/:userId', auth, (req, res) => {
  const me = req.user.id, other = get('SELECT * FROM users WHERE id = ?', Number(req.params.userId));
  if (!other) return fail(res, 404, 'not_found');
  const after = Number(req.query.after) || 0;
  const rows = all('SELECT * FROM messages WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND id > ? ORDER BY id DESC LIMIT 200', me, other.id, other.id, me, after).reverse();
  run('UPDATE messages SET read = 1 WHERE from_id = ? AND to_id = ? AND read = 0', other.id, me);
  res.json({ user: userOut(other), streak: streakOf(me, other.id), canMessage: canMessage(req.user, other), messages: rows.map((m) => ({ id: m.id, text: m.text, mine: m.from_id === me, createdAt: m.created_at, read: !!m.read, post: m.post_id ? sharedPostOut(req.user, m.post_id) : undefined })) });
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
  pushLater(other.id);
  if (c.verdict === 'review') {
    const rr = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('message', ?, ?, 'ai', 'guardian', 'Flagged by AI Guardian', ?, 'open', ?)`, Number(r.lastInsertRowid), req.user.id, c.note, now());
    queueReport(Number(rr.lastInsertRowid));
  }
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});

// Send a post or spin to friends (in their messages).
function sharedPostOut(viewer, id) {
  const p = get('SELECT * FROM posts WHERE id = ?', id); if (!p) return { gone: true };
  const a = get('SELECT * FROM users WHERE id = ?', p.user_id);
  if (!a || !canSee(viewer, p, a)) return { gone: true };
  return { id: p.id, kind: p.kind, isVideo: !!p.is_video, thumb: mediaUrl(p.thumb || (p.is_video ? null : p.media)), caption: (p.caption || '').slice(0, 120), user: userOut(a), width: p.width, height: p.height };
}
app.post('/api/posts/:id/send', auth, async (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const to = [...new Set((Array.isArray(req.body?.to) ? req.body.to : []).map(Number).filter(Boolean))].slice(0, 20);
  if (!to.length) return fail(res, 400, 'bad_request');
  if (limited('send:' + req.user.id, 60, 3600e3)) return fail(res, 429, 'too_many');
  if (team.shieldCheck(req.user.id, 'message')) return fail(res, 403, 'banned');
  const text = clean(req.body?.text, 500);
  if (text) { const c = await guard.checkText(text); if (c.verdict === 'block') return fail(res, 400, 'text_not_allowed'); }
  let sent = 0;
  for (const id of to) {
    const other = get('SELECT * FROM users WHERE id = ?', id);
    if (!canMessage(req.user, other)) continue;
    run('INSERT INTO messages (from_id, to_id, text, post_id, read, created_at) VALUES (?, ?, ?, ?, 0, ?)', req.user.id, other.id, text || '', p.id, now());
    pushLater(other.id); sent++;
  }
  res.json({ ok: true, sent });
});
// People you can send to: recent chats first, then people you follow.
app.get('/api/share-targets', auth, (req, res) => {
  const me = req.user.id, q = clean(req.query.q, 30).toLowerCase().replace(/^@/, '');
  const ids = q ? all("SELECT id FROM users WHERE id != ? AND is_ai = 0 AND (username LIKE ? OR lower(display_name) LIKE ?) LIMIT 30", me, q + '%', '%' + q + '%').map((r) => r.id)
    : [...new Set([...all('SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS o, MAX(id) m FROM messages WHERE from_id = ? OR to_id = ? GROUP BY o ORDER BY m DESC LIMIT 15', me, me, me).map((r) => r.o),
      ...all("SELECT followee_id o FROM follows WHERE follower_id = ? AND status = 'accepted' ORDER BY created_at DESC LIMIT 40", me).map((r) => r.o)])];
  res.json({ users: ids.map((id) => get('SELECT * FROM users WHERE id = ?', id)).filter((u) => u && canMessage(req.user, u)).slice(0, 30).map(userOut) });
});
// Put someone's post on your own story (a card that links to the post).
app.post('/api/posts/:id/to-story', auth, async (req, res) => {
  const p = postFor(req, res); if (!p) return;
  const a = get('SELECT * FROM users WHERE id = ?', p.user_id);
  if (p.kind === 'moment' || p.audience !== 'public' || p.album_id || (a.private && a.id !== req.user.id)) return fail(res, 400, 'not_shareable');
  if (limited('tostory:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'too_many');
  const src = p.thumb || (p.is_video ? null : p.media); if (!src) return fail(res, 400, 'not_shareable');
  const r0 = await media.shardOf(ENV, src).fetch(`https://media/get?name=${src}`); if (!r0.ok) return fail(res, 400, 'not_shareable');
  const copy = await media.store(ENV, new Uint8Array(await r0.arrayBuffer()), 'jpg');
  const stickers = JSON.stringify([{ type: 'post', pid: p.id, user: a.username, x: 0.5, y: 0.5, scale: 1, rot: 0, style: 0 }]);
  const r = run(`INSERT INTO posts (user_id, kind, caption, is_video, audience, status, media, width, height, stickers, created_at) VALUES (?, 'moment', '', 0, ?, 'ready', ?, ?, ?, ?, ?)`,
    req.user.id, req.user.private ? 'followers' : 'public', copy, p.width || 1080, p.height || 1350, stickers, now());
  if (p.user_id !== req.user.id) notify(p.user_id, req.user.id, 'story_share', p.id, null);
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});
// ---------- streaks: days in a row that two friends both sent each other a message ----------
function streakOf(a, b) {
  const days = (from, to) => new Set(all('SELECT DISTINCT created_at / 86400000 d FROM messages WHERE from_id = ? AND to_id = ? AND created_at > ?', from, to, now() - 400 * DAY).map((r) => Math.floor(r.d)));
  const da = days(a, b), db = days(b, a), today = Math.floor(now() / DAY);
  let n = 0, d = da.has(today) && db.has(today) ? today : today - 1; // today still counts as "in progress"
  while (da.has(d) && db.has(d)) { n++; d--; }
  const atRisk = n > 0 && !(da.has(today) && db.has(today));
  return { days: n, atRisk, todayMe: da.has(today), todayThem: db.has(today) };
}
// ---------- group chats ----------
const MAX_GROUP = 32;
const isMember = (chatId, userId) => !!get('SELECT 1 x FROM chat_members WHERE chat_id = ? AND user_id = ?', chatId, userId);
function chatOut(c, me) {
  const members = all('SELECT u.* FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = ? ORDER BY m.joined_at', c.id);
  const last = get('SELECT * FROM chat_messages WHERE chat_id = ? ORDER BY id DESC LIMIT 1', c.id);
  const lr = get('SELECT last_read, muted FROM chat_members WHERE chat_id = ? AND user_id = ?', c.id, me) || {};
  return { id: c.id, name: c.name, owner: c.owner_id === me, members: members.slice(0, 40).map(userOut), count: members.length, muted: !!lr.muted,
    last: last ? (last.system ? last.text : (last.from_id === me ? '' : (get('SELECT username FROM users WHERE id = ?', last.from_id)?.username || '') + ': ') + (last.text || '📷 Post')).slice(0, 80) : '', at: last?.created_at || c.created_at,
    unread: get('SELECT COUNT(*) n FROM chat_messages WHERE chat_id = ? AND id > ? AND (from_id IS NULL OR from_id != ?)', c.id, lr.last_read || 0, me).n };
}
const sysMsg = (chatId, text) => run('INSERT INTO chat_messages (chat_id, from_id, text, system, created_at) VALUES (?, NULL, ?, 1, ?)', chatId, text, now());
app.get('/api/chats', auth, (req, res) => res.json({ chats: all('SELECT c.* FROM chats c JOIN chat_members m ON m.chat_id = c.id WHERE m.user_id = ?', req.user.id).map((c) => chatOut(c, req.user.id)).sort((a, b) => b.at - a.at) }));
app.post('/api/chats', auth, async (req, res) => {
  if (limited('newchat:' + req.user.id, 10, 3600e3)) return fail(res, 429, 'too_many');
  const name = clean(req.body?.name, 50);
  if (!name) return fail(res, 400, 'bad_request');
  const c = await guard.checkText(name); if (c.verdict === 'block') return fail(res, 400, 'text_not_allowed');
  const ids = [...new Set((Array.isArray(req.body?.members) ? req.body.members : []).map(Number))].filter((id) => id && id !== req.user.id).slice(0, MAX_GROUP - 1);
  const ok = ids.map((id) => get('SELECT * FROM users WHERE id = ?', id)).filter((u) => canMessage(req.user, u));
  if (!ok.length) return fail(res, 400, 'cannot_message');
  const id = Number(run('INSERT INTO chats (name, owner_id, created_at) VALUES (?, ?, ?)', name, req.user.id, now()).lastInsertRowid);
  for (const u of [req.user, ...ok]) run('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)', id, u.id, now());
  sysMsg(id, `@${req.user.username} created “${name}”`);
  for (const u of ok) { notify(u.id, req.user.id, 'group_added', null, name); }
  res.json({ ok: true, id });
});
app.get('/api/chats/:id', auth, (req, res) => {
  const c = get('SELECT * FROM chats WHERE id = ?', Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return fail(res, 404, 'not_found');
  const after = Number(req.query.after) || 0;
  const rows = all('SELECT * FROM chat_messages WHERE chat_id = ? AND id > ? ORDER BY id DESC LIMIT 200', c.id, after).reverse();
  const top = get('SELECT MAX(id) m FROM chat_messages WHERE chat_id = ?', c.id).m || 0;
  run('UPDATE chat_members SET last_read = ? WHERE chat_id = ? AND user_id = ?', top, c.id, req.user.id);
  const users = new Map();
  const uo = (id) => { if (!users.has(id)) { const u = get('SELECT * FROM users WHERE id = ?', id); users.set(id, u ? userOut(u) : null); } return users.get(id); };
  res.json({ chat: chatOut(c, req.user.id), messages: rows.map((m) => ({ id: m.id, text: m.text, system: !!m.system, mine: m.from_id === req.user.id, user: m.from_id && !m.system ? uo(m.from_id) : null, createdAt: m.created_at, post: m.post_id ? sharedPostOut(req.user, m.post_id) : undefined })) });
});
app.post('/api/chats/:id/messages', auth, async (req, res) => {
  const c = get('SELECT * FROM chats WHERE id = ?', Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return fail(res, 404, 'not_found');
  const text = clean(req.body?.text, 2000); if (!text) return fail(res, 400, 'empty');
  if (limited('chatmsg:' + req.user.id, 120, 3600e3) || team.shieldCheck(req.user.id, 'message')) return fail(res, 429, 'too_many');
  const g = await guard.checkText(text); if (g.verdict === 'block') return fail(res, 400, 'text_not_allowed');
  const id = Number(run('INSERT INTO chat_messages (chat_id, from_id, text, created_at) VALUES (?, ?, ?, ?)', c.id, req.user.id, text, now()).lastInsertRowid);
  run('UPDATE chat_members SET last_read = ? WHERE chat_id = ? AND user_id = ?', id, c.id, req.user.id);
  for (const m of all('SELECT user_id FROM chat_members WHERE chat_id = ? AND user_id != ? AND muted = 0', c.id, req.user.id)) pushLater(m.user_id);
  if (g.verdict === 'review') { const rr = run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('chat_message', ?, ?, 'ai', 'guardian', 'Flagged by AI Guardian', ?, 'open', ?)`, id, req.user.id, g.note || '', now()); queueReport(Number(rr.lastInsertRowid)); }
  res.json({ ok: true, id });
});
app.post('/api/chats/:id/members', auth, (req, res) => {
  const c = get('SELECT * FROM chats WHERE id = ?', Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return fail(res, 404, 'not_found');
  const n = get('SELECT COUNT(*) n FROM chat_members WHERE chat_id = ?', c.id).n;
  const ids = [...new Set((req.body?.members || []).map(Number))].slice(0, MAX_GROUP - n);
  let added = 0;
  for (const id of ids) { const u = get('SELECT * FROM users WHERE id = ?', id); if (!u || isMember(c.id, u.id) || !canMessage(req.user, u)) continue;
    run('INSERT INTO chat_members (chat_id, user_id, joined_at) VALUES (?, ?, ?)', c.id, u.id, now()); sysMsg(c.id, `@${req.user.username} added @${u.username}`); notify(u.id, req.user.id, 'group_added', null, c.name); added++; }
  res.json({ ok: true, added });
});
app.post('/api/chats/:id/settings', auth, async (req, res) => {
  const c = get('SELECT * FROM chats WHERE id = ?', Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return fail(res, 404, 'not_found');
  if (req.body?.muted !== undefined) run('UPDATE chat_members SET muted = ? WHERE chat_id = ? AND user_id = ?', req.body.muted ? 1 : 0, c.id, req.user.id);
  if (req.body?.name) { const name = clean(req.body.name, 50); const g = await guard.checkText(name); if (g.verdict === 'block') return fail(res, 400, 'text_not_allowed'); run('UPDATE chats SET name = ? WHERE id = ?', name, c.id); sysMsg(c.id, `@${req.user.username} renamed the group to “${name}”`); }
  if (req.body?.remove && c.owner_id === req.user.id) { const u = get('SELECT * FROM users WHERE id = ?', Number(req.body.remove)); if (u && u.id !== req.user.id) { run('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?', c.id, u.id); sysMsg(c.id, `@${req.user.username} removed @${u.username}`); } }
  res.json({ ok: true });
});
app.post('/api/chats/:id/leave', auth, (req, res) => {
  const c = get('SELECT * FROM chats WHERE id = ?', Number(req.params.id));
  if (!c || !isMember(c.id, req.user.id)) return fail(res, 404, 'not_found');
  run('DELETE FROM chat_members WHERE chat_id = ? AND user_id = ?', c.id, req.user.id); sysMsg(c.id, `@${req.user.username} left`);
  const next = get('SELECT user_id FROM chat_members WHERE chat_id = ? ORDER BY joined_at LIMIT 1', c.id);
  if (!next) run('DELETE FROM chats WHERE id = ?', c.id); else if (c.owner_id === req.user.id) run('UPDATE chats SET owner_id = ? WHERE id = ?', next.user_id, c.id);
  res.json({ ok: true });
});
// ---------- translate (Workers AI, m2m100) ----------
app.post('/api/translate', auth, async (req, res) => {
  const text = clean(req.body?.text, 1500), to = ['en', 'nl', 'de', 'fr', 'es', 'it', 'pl', 'pt', 'sv', 'da', 'fi', 'cs', 'ro', 'hu', 'el', 'bg', 'hr', 'sk', 'sl', 'lt', 'lv', 'et'].includes(req.body?.to) ? req.body.to : req.user.lang || 'en';
  if (!text) return fail(res, 400, 'empty');
  const k = sha(to + '|' + text), c = get('SELECT text FROM translations WHERE k = ?', k);
  if (c) return res.json({ text: c.text, cached: true });
  if (limited('tr:' + req.user.id, 120, 3600e3)) return fail(res, 429, 'too_many');
  if (!ENV.AI) return fail(res, 503, 'ai_offline');
  try {
    const r = await ENV.AI.run('@cf/meta/m2m100-1.2b', { text, target_lang: to });
    const out = String(r?.translated_text || '').trim(); if (!out) return fail(res, 503, 'ai_offline');
    run('INSERT OR REPLACE INTO translations (k, text, created_at) VALUES (?, ?, ?)', k, out, now());
    res.json({ text: out });
  } catch { fail(res, 503, 'ai_offline'); }
});
// ---------- Europe map: posts per country (last 30 days) ----------
app.get('/api/map', auth, (req, res) => {
  const rows = all("SELECT p.country c, COUNT(*) n FROM posts p JOIN users u ON u.id = p.user_id WHERE p.country IS NOT NULL AND p.audience = 'public' AND p.status = 'ready' AND u.private = 0 AND p.kind IN ('photo','reel') AND p.created_at > ? GROUP BY p.country", now() - 30 * DAY);
  res.json({ countries: rows.map((r) => ({ code: r.c, posts: r.n })) });
});
app.get('/api/map/:code', auth, (req, res) => {
  const code = String(req.params.code || '').toLowerCase(); if (!COUNTRY_CODES.has(code)) return fail(res, 404, 'not_found');
  const rows = all("SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id WHERE p.country = ? AND p.audience = 'public' AND p.status = 'ready' AND u.private = 0 AND p.kind IN ('photo','reel') AND p.album_id IS NULL ORDER BY p.created_at DESC LIMIT 120", code)
    .filter((p) => canSee(req.user, p) && !isLocked(req.user, p));
  res.json({ code, posts: rows.map((p) => postOut(req.user, p)) });
});
// ---------- creator statistics ----------
function postStats(p) {
  const v = get('SELECT COUNT(*) n, AVG(ms) ms, SUM(completed) done, SUM(skipped) sk, SUM(loops) loops FROM views WHERE post_id = ?', p.id);
  const n = (sql) => get(sql, p.id).n;
  return { id: p.id, kind: p.kind, thumb: mediaUrl(p.thumb || (p.is_video ? null : p.media)), caption: (p.caption || '').slice(0, 60), createdAt: p.created_at,
    views: v.n, avgWatchS: v.ms ? Math.round(v.ms / 100) / 10 : 0, completion: v.n ? Math.round(((v.done || 0) / v.n) * 100) : 0, skips: v.n ? Math.round(((v.sk || 0) / v.n) * 100) : 0, rewatches: v.loops || 0,
    likes: n('SELECT COUNT(*) n FROM likes WHERE post_id = ?'), comments: n("SELECT COUNT(*) n FROM comments WHERE post_id = ? AND status = 'visible'"), saves: n('SELECT COUNT(*) n FROM saves WHERE post_id = ?'),
    shares: n("SELECT COUNT(*) n FROM interactions WHERE post_id = ? AND kind = 'share'"), reposts: n('SELECT COUNT(*) n FROM reposts WHERE post_id = ?'), opens: n("SELECT COUNT(*) n FROM interactions WHERE post_id = ? AND kind = 'open'") };
}
app.get('/api/me/stats', auth, (req, res) => {
  const me = req.user.id, days = Math.max(7, Math.min(90, Number(req.query.days) || 28)), since = now() - days * DAY;
  const posts = all("SELECT * FROM posts WHERE user_id = ? AND kind IN ('photo','reel') AND status = 'ready' ORDER BY created_at DESC LIMIT 60", me).map(postStats);
  const sum = (k) => posts.reduce((a, p) => a + (p[k] || 0), 0);
  const daily = [];
  for (let d = Math.min(days, 28) - 1; d >= 0; d--) {
    const from = now() - (d + 1) * DAY, to = now() - d * DAY;
    daily.push({ day: new Date(to).toISOString().slice(5, 10), views: get('SELECT COUNT(*) n FROM views v JOIN posts p ON p.id = v.post_id WHERE p.user_id = ? AND v.user_id != ? AND v.created_at > ? AND v.created_at <= ?', me, me, from, to).n,
      followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted' AND created_at > ? AND created_at <= ?", me, from, to).n });
  }
  res.json({ days, followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", me).n, newFollowers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted' AND created_at > ?", me, since).n,
    profileVisits: get("SELECT COUNT(*) n FROM interactions WHERE author_id = ? AND kind = 'profile' AND created_at > ?", me, since).n,
    reach: get('SELECT COUNT(DISTINCT v.user_id) n FROM views v JOIN posts p ON p.id = v.post_id WHERE p.user_id = ? AND v.user_id != ? AND v.created_at > ?', me, me, since).n,
    totals: { views: sum('views'), likes: sum('likes'), comments: sum('comments'), saves: sum('saves'), shares: sum('shares') },
    topCountries: all('SELECT u.country c, COUNT(DISTINCT v.user_id) n FROM views v JOIN posts p ON p.id = v.post_id JOIN users u ON u.id = v.user_id WHERE p.user_id = ? AND v.user_id != ? AND v.created_at > ? AND u.country IS NOT NULL GROUP BY u.country ORDER BY n DESC LIMIT 5', me, me, since).map((r) => ({ code: r.c, people: r.n })),
    daily, posts });
});
app.get('/api/posts/:id/stats', auth, (req, res) => {
  const p = get('SELECT * FROM posts WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id); if (!p) return fail(res, 404, 'not_found');
  res.json(postStats(p));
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
// The recap is a slideshow with music that the app plays itself (no video rendering needed).
app.get('/api/albums/:id/recap', auth, (req, res) => {
  const a = albumFor(req, Number(req.params.id));
  if (!a) return fail(res, 404, 'not_found');
  const items = all("SELECT * FROM posts WHERE album_id = ? AND status = 'ready' AND kind != 'moment' ORDER BY created_at ASC LIMIT 60", a.id).filter((p) => canSee(req.user, p));
  if (items.length < 2) return fail(res, 400, 'need_more');
  const sound = get('SELECT * FROM sounds ORDER BY RANDOM() LIMIT 1');
  res.json({ title: a.title, items: items.map((p) => ({ id: p.id, isVideo: !!p.is_video, src: mediaUrl(p.is_video ? p.thumb || p.media : p.media), user: p.user_id })),
    sound: sound ? { title: sound.title, artist: sound.artist, url: mediaUrl(sound.file) } : null });
});
app.delete('/api/albums/:id', auth, (req, res) => {
  const a = albumFor(req, Number(req.params.id));
  if (!a) return fail(res, 404, 'not_found');
  if (a.owner_id === req.user.id) {
    const files = all('SELECT media, thumb FROM posts WHERE album_id = ?', a.id);
    run('DELETE FROM albums WHERE id = ?', a.id);
    removeFiles(...files.flatMap((f) => [f.media, f.thumb]));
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
const judgeLater = (id) => queueReport(id);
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

// Verification needs a short face video (all sides of your face) and a photo of something with your name on it.
// These files are only visible to the owner and are deleted as soon as the request is decided. No face recognition is used.
app.post('/api/verify', auth, upload({ maxMb: 40, accept: /^(image|video)\// }), async (req, res) => {
  const b = req.body || {};
  if (req.user.verified) return fail(res, 400, 'already_verified');
  if (get("SELECT 1 x FROM verify_requests WHERE user_id = ? AND (status = 'open' OR (status = 'rejected' AND handled_at > ?))", req.user.id, now() - 30 * DAY)) return fail(res, 409, 'already_requested');
  const category = ['creator', 'artist', 'athlete', 'public_figure', 'journalist', 'brand', 'organisation', 'other'].includes(b.category) ? b.category : 'other';
  const reason = clean(b.reason, 800), links = clean(b.links, 800);
  if (reason.length < 10 || !links) return fail(res, 400, 'bad_request');
  if (b.method === 'links') {
    // No face video, no document: the owner checks the links (Kring looks for the code itself where it can).
    const code = verifyCode(req.user), found = await findCodeOnLinks(links, code);
    const rq = run('INSERT INTO verify_requests (user_id, category, reason, links, status, method, code, ai_check, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', req.user.id, category, reason, links, 'open', 'links', code,
      JSON.stringify({ ok: false, confidence: 0, codeFoundAt: found, summary: found ? 'code found on ' + found : 'code not found automatically – check the links by hand', problems: [] }), now());
    const u = req.user, stats = { ageDays: Math.floor((now() - u.created_at) / DAY), posts: get("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND status = 'ready'", u.id).n, followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", u.id).n };
    const advice = await team.verifyAdvice({ category, reason, links }, u, stats).catch(() => null);
    if (advice) run('UPDATE verify_requests SET note = ? WHERE id = ?', advice, Number(rq.lastInsertRowid));
    team.log('verify', 'request without video', '@' + u.username, found ? 'code found on ' + found : 'code not found automatically');
    notify(get("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1")?.id, null, 'verify_review', null, '@' + u.username);
    return res.json({ ok: true, result: 'owner', codeFound: !!found });
  }
  const vf = req.files?.video?.[0], df = req.files?.doc?.[0];
  if (!vf || !/^video\//.test(vf.type)) return fail(res, 400, 'verify_video_needed');
  if (!df || !/^image\/jpeg$/.test(df.type)) return fail(res, 400, 'verify_doc_needed');
  if (b.consentAi !== '1') return fail(res, 400, 'verify_consent_needed');
  let video, doc, docBlur = null, docBytes, docSmall = null, frames = [];
  try {
    let vb = await vf.arrayBuffer(); const ext = videoExt(vb); if (!ext) return fail(res, 400, 'bad_video');
    if (ext === 'mp4') vb = stripMp4Meta(vb);
    docBytes = cleanJpeg(await df.arrayBuffer()).bytes;
    for (const f of (req.files?.frames || []).slice(0, 5)) { try { frames.push(cleanJpeg(await f.arrayBuffer()).bytes); } catch {} }
    try { if (req.files?.docframe?.[0]) docSmall = cleanJpeg(await req.files.docframe[0].arrayBuffer()).bytes; } catch {}
    // Stored encrypted (AES-256-GCM) in the EU; only the owner can open them, and they are deleted after the decision.
    const key = await verifyKey();
    video = await encryptStore(ENV, key, new Uint8Array(vb), TYPES_V[ext]);
    doc = await encryptStore(ENV, key, docBytes, 'image/jpeg');
    // The phone also sends a strongly pixelated copy; it is what the owner sees when numbers on an ID were not covered.
    try { if (req.files?.docblur?.[0]) docBlur = await encryptStore(ENV, key, cleanJpeg(await req.files.docblur[0].arrayBuffer()).bytes, 'image/jpeg'); } catch {}
  } catch { return fail(res, 400, 'bad_media'); }
  const r = run('INSERT INTO verify_requests (user_id, category, reason, links, status, video, doc, doc_blur, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', req.user.id, category, reason, links, 'open', video, doc, docBlur, now());
  const rid = Number(r.lastInsertRowid), u = req.user;
  const stats = { ageDays: Math.floor((now() - u.created_at) / DAY), posts: get("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND status = 'ready'", u.id).n, followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", u.id).n };
  const [advice, check] = await Promise.all([team.verifyAdvice({ category, reason, links }, u, stats), aiIdentityCheck(frames, docSmall || (docBytes.length < 700000 ? docBytes : null), u)]);
  if (advice) run('UPDATE verify_requests SET note = ? WHERE id = ?', advice, rid);
  run('UPDATE verify_requests SET ai_check = ? WHERE id = ?', JSON.stringify(check), rid);
  // Numbers left visible on an ID (or the AI could not check it): delete the sharp document right away.
  // The owner then only ever gets the pixelated copy, together with the name the AI read.
  if (check.exposed) {
    removeFiles(doc);
    run('UPDATE verify_requests SET doc = ?, doc_blur = NULL, doc_blurred = 1 WHERE id = ?', docBlur, rid);
    team.log('verify', 'document blurred for privacy', '@' + u.username, check.problems.includes('ai_offline') ? 'AI could not check the document' : 'sensitive numbers were visible');
  }
  team.log('verify', 'checked request', '@' + u.username, `${check.summary}${advice ? ' | ' + advice : ''}`);
  const result = await aiVerifyDecision(rid, check, advice);
  res.json({ ok: true, result });
});
// ---------- AI Verify: identity check on a few video frames + the name document ----------
const TYPES_V = { mp4: 'video/mp4', webm: 'video/webm' };
async function verifyKey() {
  let hex = ENV.VERIFY_KEY && /^[a-f0-9]{64}$/.test(ENV.VERIFY_KEY) ? ENV.VERIFY_KEY : meta.get('verify_key');
  if (!hex) { hex = randomKeyHex(); meta.set('verify_key', hex); }
  return sealKey(hex);
}
const b64of = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
async function aiIdentityCheck(frames, docBytes, u) {
  const none = { ok: false, confidence: 0, exposed: true, summary: 'AI not available – needs the owner', problems: ['ai_offline'] };
  if (!ENV.AI || ENV.AI_TEAM === 'off' || !frames.length || !docBytes) return none;
  const prompt = `You help verify accounts on the social app Kring. You get ${frames.length} frames from a selfie video, then one photo of a document or note.
The account name is "${u.display_name}" (username @${u.username}). Answer ONLY with JSON:
{"real_person":true|false,"same_person_all_frames":true|false,"angles_shown":["front","left","right","up","down"],"looks_like_screen_or_photo_of_photo":true|false,
"document_shows_name":true|false,"name_on_document":"text","name_matches_account":true|false,"face_on_document":true|false,"face_matches_document":true|false|null,
"is_id_document":true|false,"sensitive_visible":true|false,"birthdate_visible":true|false,
"confidence":0..1,"problems":["short notes"]}
sensitive_visible = on the document you can still read a document number, citizen/personal number (like BSN), the machine-readable code lines (<<<), a barcode, a signature or an address. Only name, date of birth and photo are allowed to be visible; black blocks covering the rest are expected and fine.
Be strict: if anything is unclear, lower the confidence. Do not guess names. Never copy numbers into your answer.`;
  try {
    const content = [{ type: 'text', text: prompt }, ...frames.slice(0, 4).map((f) => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64of(f) } })), { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64of(docBytes) } }];
    const out = await Promise.race([ENV.AI.run(ENV.VISION_MODEL || '@cf/mistralai/mistral-small-3.1-24b-instruct', { messages: [{ role: 'user', content }], max_tokens: 300, temperature: 0 }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 45000))]);
    const txt = out?.response ?? out; const j = typeof txt === 'object' ? txt : JSON.parse((String(txt).match(/\{[\s\S]*\}/) || ['{}'])[0]);
    const angles = Array.isArray(j.angles_shown) ? j.angles_shown : [];
    const ok = j.real_person === true && j.same_person_all_frames === true && j.looks_like_screen_or_photo_of_photo !== true && angles.length >= 3 && j.document_shows_name === true && j.name_matches_account === true && j.face_matches_document !== false;
    const confidence = Math.max(0, Math.min(1, Number(j.confidence) || 0));
    const problems = (Array.isArray(j.problems) ? j.problems : []).slice(0, 5).map((x) => String(x).slice(0, 80));
    return { ok, confidence, idDoc: j.is_id_document === true, exposed: j.sensitive_visible !== false, realPerson: j.real_person === true, sides: angles.length, nameOnDocument: String(j.name_on_document || '').slice(0, 60), nameMatches: j.name_matches_account === true,
      faceMatches: j.face_matches_document, problems, summary: `${ok ? 'identity looks right' : 'identity not confirmed'} (${Math.round(confidence * 100)}%), ${angles.length} sides shown${problems.length ? ': ' + problems.join('; ') : ''}` };
  } catch { return none; }
}
// Clear cases are decided by AI; anything in doubt goes to the owner. Files are deleted as soon as a decision is made.
async function aiVerifyDecision(rid, check, advice) {
  const r = get('SELECT * FROM verify_requests WHERE id = ?', rid); if (!r) return 'owner';
  const notable = /^APPROVE/.test(advice || '');
  let decision = null, why = '';
  if (check.ok && check.confidence >= 0.85 && notable) { decision = 'approved'; why = 'identity and notability confirmed by AI'; }
  else if (!check.problems.includes('ai_offline') && check.confidence >= 0.9 && (!check.realPerson || check.sides < 2)) { decision = 'rejected'; why = 'the video did not clearly show a real face from several sides'; }
  if (!decision) { notify(get("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1")?.id, null, 'verify_review', null, '@' + get('SELECT username FROM users WHERE id = ?', r.user_id)?.username); return 'owner'; }
  removeFiles(r.video, r.doc, r.doc_blur);
  run('UPDATE verify_requests SET status = ?, video = NULL, doc = NULL, doc_blur = NULL, handled_at = ?, decided_by_ai = 1 WHERE id = ?', decision, now(), rid);
  if (decision === 'approved') run("UPDATE users SET verified = 1, verified_label = COALESCE(verified_label, ?) WHERE id = ?", null, r.user_id);
  notify(r.user_id, null, decision === 'approved' ? 'verified' : 'verify_rejected', null, why);
  team.log('verify', decision === 'approved' ? 'approved badge' : 'rejected badge', '@' + get('SELECT username FROM users WHERE id = ?', r.user_id)?.username, why);
  return decision;
}
// Verification without a video: put a personal code in the bio of another social account you link.
const verifyCode = (u) => 'KRING-' + sha('vcode:' + u.id + ':' + (meta.get('verify_key') || '')).slice(0, 6).toUpperCase();
async function findCodeOnLinks(links, code) {
  const urls = String(links).split(/\s+/).filter((x) => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(x) && !/^https:\/\/[\d.]+/.test(x)).slice(0, 4);
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'KringVerify/1.0 (+https://kring.kringapp.workers.dev)' }, redirect: 'follow', signal: AbortSignal.timeout(6000) });
      if (!r.ok) continue;
      const txt = (await r.text()).slice(0, 600000);
      if (txt.toUpperCase().includes(code)) return url;
    } catch {}
  }
  return null;
}
// Withdraw an open request: the video and document are deleted right away (consent taken back).
app.delete('/api/verify', auth, (req, res) => {
  const r = get("SELECT * FROM verify_requests WHERE user_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1", req.user.id);
  if (!r) return fail(res, 404, 'not_found');
  removeFiles(r.video, r.doc, r.doc_blur);
  run("UPDATE verify_requests SET status = 'withdrawn', video = NULL, doc = NULL, doc_blur = NULL, handled_at = ? WHERE id = ?", now(), r.id);
  team.log('verify', 'request withdrawn, files deleted', '@' + req.user.username, '');
  res.json({ ok: true });
});
app.get('/api/verify', auth, (req, res) => {
  res.json({ code: verifyCode(req.user), request: get('SELECT category, status, created_at, handled_at FROM verify_requests WHERE user_id = ? ORDER BY id DESC LIMIT 1', req.user.id) || null });
});

app.post('/api/helper', auth, async (req, res) => {
  if (limited('helper:' + req.user.id, 20, 3600e3)) return fail(res, 429, 'too_many');
  const answer = await team.helper(clean(req.body?.question, 800), Array.isArray(req.body?.history) ? req.body.history : []);
  res.json({ answer, offline: !answer });
});

// ---------- ads ----------
function pickAds(user, placement, n) {
  if (n <= 0 || !business()) return []; // no paid ads without a KVK registration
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
function cleanMusic(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.type === 'spotify' && /^[A-Za-z0-9]{22}$/.test(String(m.id))) {
    const thumb = /^https:\/\/(i\.scdn\.co|image-cdn-[a-z]{2}\.spotifycdn\.com)\/[\w\-/.]+$/.test(String(m.thumb || '')) ? m.thumb : null;
    return { type: 'spotify', id: m.id, title: clean(m.title, 100) || 'Spotify', artist: clean(m.artist, 100), thumb, preview: /^\d{1,15}$/.test(String(m.preview || '')) ? String(m.preview) : undefined };
  }
  if (m.type === 'soundcloud' && /^https:\/\/(on\.)?soundcloud\.com\/[\w\-/.%]+$/.test(String(m.url || ''))) {
    const thumb = /^https:\/\/i\d?\.sndcdn\.com\/[\w\-/.]+$/.test(String(m.thumb || '')) ? m.thumb : null;
    return { type: 'soundcloud', url: String(m.url).slice(0, 300), title: clean(m.title, 100) || 'SoundCloud', artist: clean(m.artist, 100), thumb, preview: /^\d{1,15}$/.test(String(m.preview || '')) ? String(m.preview) : undefined };
  }
  if (m.type === 'deezer' && /^\d{1,15}$/.test(String(m.id))) {
    const thumb = /^https:\/\/(e-)?cdns?-images\.dzcdn\.net\/[\w\-/.]+$/.test(String(m.thumb || '')) ? m.thumb : null;
    return { type: 'deezer', id: String(m.id), title: clean(m.title, 100) || 'Deezer', artist: clean(m.artist, 100), thumb };
  }
  if (m.type === 'youtube' && /^[\w-]{11}$/.test(String(m.id))) {
    const thumb = /^https:\/\/i\.ytimg\.com\/[\w\-/.]+$/.test(String(m.thumb || '')) ? m.thumb : null;
    return { type: 'youtube', id: m.id, title: clean(m.title, 100) || 'YouTube', artist: clean(m.artist, 100), thumb, preview: /^\d{1,15}$/.test(String(m.preview || '')) ? String(m.preview) : undefined };
  }
  if (m.type === 'sound') {
    const s = get('SELECT * FROM sounds WHERE id = ?', Number(m.id));
    return s ? { type: 'sound', id: s.id, title: s.title, artist: s.artist, keep: !!m.keep } : null;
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
  const raw = String(req.query.url || '').trim();
  // SoundCloud (Berlin) and YouTube Music: link + official embed player, looked up with their free oEmbed service.
  if (/^https?:\/\/(on\.|m\.)?soundcloud\.com\//.test(raw)) {
    try {
      const o = await fetchJson('https://soundcloud.com/oembed?format=json&url=' + encodeURIComponent(raw));
      const src = (String(o.html || '').match(/url=([^&"]+)/) || [])[1];
      const url = src ? decodeURIComponent(src) : raw;
      const canonical = /^https:\/\/api\.soundcloud\.com\//.test(url) ? raw.replace(/^http:/, 'https:').replace(/\?.*$/, '') : url;
      const full = String(o.title || ''), cut = full.lastIndexOf(' by ');
      const title = cut > 0 ? full.slice(0, cut) : full, artist = cut > 0 ? full.slice(cut + 4) : '';
      return res.json({ track: cleanMusic({ type: 'soundcloud', url: canonical.replace('//m.', '//'), title: title || o.title, artist: o.author_name || artist || '', thumb: o.thumbnail_url }) });
    } catch { return fail(res, 400, 'bad_music'); }
  }
  const yt = raw.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/);
  if (yt) {
    try {
      const o = await fetchJson('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + yt[1]));
      return res.json({ track: cleanMusic({ type: 'youtube', id: yt[1], title: o.title, artist: String(o.author_name || '').replace(/ - Topic$/, ''), thumb: o.thumbnail_url }) });
    } catch { return res.json({ track: cleanMusic({ type: 'youtube', id: yt[1], title: 'YouTube', artist: '' }) }); }
  }
  const m = raw.match(/(?:open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/);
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
// Deezer (made in France): free song search with 30-second previews, no account or link needed.
const deezerOut = (t) => cleanMusic({ type: 'deezer', id: t.id, title: t.title_short || t.title, artist: t.artist?.name || '', thumb: t.album?.cover_medium || t.album?.cover_small });
app.get('/api/music/find', auth, async (req, res) => {
  if (limited('dz:' + req.user.id, 200, 3600e3)) return fail(res, 429, 'too_many');
  const q = clean(req.query.q, 80);
  try {
    const j = await fetchJson(q ? `https://api.deezer.com/search?limit=15&q=${encodeURIComponent(q)}` : 'https://api.deezer.com/chart/0/tracks?limit=15');
    res.json({ tracks: (j.data || []).map(deezerOut).filter(Boolean), source: 'deezer' });
  } catch { res.json({ tracks: [], error: true }); }
});
const previewCache = new Map();
async function withPreview(m) {
  if (!m || m.type === 'sound' || m.type === 'deezer' || m.preview) return m;
  try {
    // Find the same song on Deezer for a 30-second preview that can play by itself. Try artist + title, then the title alone.
    const title = String(m.title || '').replace(/\(.*?\)|\[.*?\]|official (music )?video|lyrics?|\bft\.?.*$|\bfeat\.?.*$/gi, '').replace(/\s+[-–]\s+.*$/, '').trim();
    for (const q of [`${m.artist || ''} ${title}`.trim(), title, String(m.title || '')]) {
      if (!q) continue;
      const j = await fetchJson('https://api.deezer.com/search?limit=1&q=' + encodeURIComponent(q)).catch(() => null);
      if (j?.data?.[0]?.id && j.data[0].preview) { m.preview = String(j.data[0].id); break; }
    }
  } catch {}
  return m;
}
app.get('/api/music/preview/:id', auth, async (req, res) => {
  const id = String(req.params.id); if (!/^\d{1,15}$/.test(id)) return res.sendStatus(404);
  let c = previewCache.get(id);
  if (!c || c.at < now() - 30 * 60e3) { try { const t = await fetchJson('https://api.deezer.com/track/' + id); c = { url: t.preview, at: now() }; previewCache.set(id, c); } catch { return res.sendStatus(404); } }
  if (!/^https:\/\/cdn[\w-]*\.dzcdn\.net\//.test(String(c.url || ''))) return res.sendStatus(404);
  res.redirect(c.url);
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
// ---------- connect your own Spotify account (recently played + top tracks in the music picker) ----------
const SPOTIFY_SCOPES = 'user-read-recently-played user-top-read';
async function spotifyUserToken(uid) {
  const l = get('SELECT * FROM spotify_links WHERE user_id = ?', uid);
  if (!l) return null;
  if (l.expires_at > now() + 60e3) return l.access_token;
  try {
    const j = await fetchJson('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(SPOTIFY_ID + ':' + SPOTIFY_SECRET).toString('base64') },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: l.refresh_token }).toString() });
    run('UPDATE spotify_links SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ? WHERE user_id = ?', j.access_token, j.refresh_token || null, now() + j.expires_in * 1000, uid);
    return j.access_token;
  } catch { return null; }
}
app.get('/api/spotify/status', auth, (req, res) => {
  const l = get('SELECT display_name FROM spotify_links WHERE user_id = ?', req.user.id);
  res.json({ available: !!(SPOTIFY_ID && SPOTIFY_SECRET), connected: !!l, name: l?.display_name || null });
});
app.post('/api/spotify/connect', auth, (req, res) => {
  if (!SPOTIFY_ID || !SPOTIFY_SECRET) return fail(res, 400, 'spotify_off');
  const state = crypto.randomBytes(18).toString('hex');
  const redirect = originOf(req) + '/api/spotify/callback';
  temp.set('spot:' + state, { uid: req.user.id, redirect }, 15 * 60e3);
  res.json({ url: 'https://accounts.spotify.com/authorize?' + new URLSearchParams({ client_id: SPOTIFY_ID, response_type: 'code', redirect_uri: redirect, scope: SPOTIFY_SCOPES, state }).toString() });
});
app.get('/api/spotify/callback', auth, async (req, res) => {
  const st = temp.get('spot:' + String(req.query.state || '')); temp.del('spot:' + String(req.query.state || ''));
  if (!st || st.uid !== req.user.id || !req.query.code) return res.redirect('/#/settings/spotify?err=1');
  try {
    const j = await fetchJson('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(SPOTIFY_ID + ':' + SPOTIFY_SECRET).toString('base64') },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: st.redirect }).toString() });
    let me = {}; try { me = await fetchJson('https://api.spotify.com/v1/me', { headers: { authorization: 'Bearer ' + j.access_token } }); } catch {}
    run(`INSERT INTO spotify_links (user_id, spotify_id, display_name, access_token, refresh_token, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET spotify_id = excluded.spotify_id, display_name = excluded.display_name, access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at`,
      req.user.id, me.id || null, clean(me.display_name || me.id || 'Spotify', 80), j.access_token, j.refresh_token, now() + j.expires_in * 1000, now());
    res.redirect('/#/settings/spotify?ok=1');
  } catch { res.redirect('/#/settings/spotify?err=1'); }
});
app.delete('/api/spotify', auth, (req, res) => { run('DELETE FROM spotify_links WHERE user_id = ?', req.user.id); res.json({ ok: true }); });
app.get('/api/spotify/mine', auth, async (req, res) => {
  const tok = await spotifyUserToken(req.user.id);
  if (!tok) return res.json({ connected: false, recent: [], top: [] });
  const h = { headers: { authorization: 'Bearer ' + tok } };
  const [rec, top] = await Promise.all([
    fetchJson('https://api.spotify.com/v1/me/player/recently-played?limit=20', h).catch(() => ({ items: [] })),
    fetchJson('https://api.spotify.com/v1/me/top/tracks?limit=20&time_range=short_term', h).catch(() => ({ items: [] })),
  ]);
  const uniq = (arr) => { const seen = new Set(); return arr.filter((x) => x && !seen.has(x.id) && seen.add(x.id)); };
  res.json({ connected: true, recent: uniq((rec.items || []).map((i) => cleanMusic(trackOut(i.track)))), top: uniq((top.items || []).map((t) => cleanMusic(trackOut(t)))) });
});
app.get('/api/sounds', auth, (req, res) => {
  res.json({ sounds: all('SELECT * FROM sounds ORDER BY id DESC LIMIT 200').map((s) => ({ id: s.id, title: s.title, artist: s.artist, duration: s.duration, url: mediaUrl(s.file), license: s.license })) });
});

// ---------- watch signals for the algorithm ----------
// What you watch, how long, how often and what you skip: the strongest signals for your For you page.
app.post('/api/views', auth, (req, res) => {
  const b = req.body || {}, id = Number(b.postId), ms = Math.max(0, Math.min(600000, Number(b.ms) || 0)), done = b.completed ? 1 : 0;
  const loops = Math.max(0, Math.min(50, Number(b.loops) || 0)), skipped = b.skipped && !done ? 1 : 0, dur = Math.max(0, Math.min(600000, Number(b.duration) || 0)) || null;
  if (!id || !get('SELECT 1 x FROM posts WHERE id = ?', id)) return res.json({ ok: true });
  run(`INSERT INTO views (user_id, post_id, ms, completed, loops, skipped, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, post_id) DO UPDATE SET ms = MAX(ms, excluded.ms), completed = MAX(completed, excluded.completed), loops = MAX(loops, excluded.loops),
      skipped = CASE WHEN excluded.completed = 1 OR excluded.ms > views.ms THEN excluded.skipped ELSE views.skipped END, duration_ms = COALESCE(excluded.duration_ms, views.duration_ms), created_at = excluded.created_at`,
    req.user.id, id, ms, done, loops, skipped, dur, now());
  algo.forget(req.user.id);
  res.json({ ok: true });
});
// Taps that say something about taste: opening a post, visiting a profile, sharing, turning the sound on.
app.post('/api/events', auth, (req, res) => {
  const list = (Array.isArray(req.body?.events) ? req.body.events : []).slice(0, 30);
  if (limited('events:' + req.user.id, 600, 3600e3)) return res.json({ ok: true });
  for (const e of list) {
    if (!['open', 'profile', 'share', 'sound'].includes(e?.kind)) continue;
    const pid = Number(e.postId) || null; let author = Number(e.userId) || null;
    if (pid) author = get('SELECT user_id FROM posts WHERE id = ?', pid)?.user_id || author;
    if (!author || author === req.user.id) continue;
    run('INSERT INTO interactions (user_id, post_id, author_id, kind, created_at) VALUES (?, ?, ?, ?, ?)', req.user.id, pid, author, e.kind, now());
  }
  res.json({ ok: true });
});

// ---------- statistics (only for people who allowed statistics cookies) ----------
app.post('/api/stats', (req, res) => {
  const b = req.body || {};
  if (!b.consent || (req.user && !req.user.consent_analytics)) return res.json({ ok: true });
  if (limited('stats:' + req.ip, 300, 3600e3)) return res.json({ ok: true });
  const page = String(b.page || '/').replace(/^\/(u|p|messages|albums)\/[^/?]+.*/, '/$1/…').replace(/\?.*$/, '').slice(0, 40);
  const ua = String(req.get('user-agent') || '');
  const device = /iPad|Tablet/i.test(ua) ? 'tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'mobile' : 'desktop';
  const day = new Date().toISOString().slice(0, 10);
  // A visitor id that changes every day and can't be traced back to a person.
  const visitor = sha(SECRET + day + (req.user ? 'u' + req.user.id : 'v' + clean(b.vid, 40) + req.ip)).slice(0, 16);
  const geo = clean(req.get('x-geo-country'), 2).toLowerCase();
  run('INSERT INTO stats_views (day, visitor, page, device, country, region, lang, ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    day, visitor, page, device, COUNTRY_CODES.has(geo) ? geo : req.user?.country || null, clean(req.get('x-geo-region'), 60) || null, LANGS.includes(b.lang) ? b.lang : null, Math.max(0, Math.min(3600e3, Number(b.ms) || 0)), now());
  res.json({ ok: true });
});

// ---------- log in with Mastodon (European, decentralised) ----------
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
    temp.set('oauth:' + state, { inst, redirect, at: now() }, 15 * 60e3);
    res.set('Set-Cookie', `kring_oauth=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=900${req.secure ? '; Secure' : ''}`);
    res.json({ url: `https://${inst}/oauth/authorize?client_id=${encodeURIComponent(a.client_id)}&scope=read:accounts&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&state=${state}` });
  } catch { fail(res, 400, 'instance_unreachable'); }
});
app.get('/api/auth/mastodon/callback', async (req, res) => {
  const st = temp.get('oauth:' + String(req.query.state || ''));
  temp.del('oauth:' + String(req.query.state || ''));
  if (!st || cookie(req, 'kring_oauth') !== req.query.state || now() - st.at > 15 * 60e3 || !req.query.code) return res.redirect('/#/login?err=mastodon');
  try {
    const a = get('SELECT * FROM oauth_apps WHERE instance = ? AND redirect = ?', st.inst, st.redirect);
    const tok = await fetchJson(`https://${st.inst}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant_type: 'authorization_code', client_id: a.client_id, client_secret: a.client_secret, redirect_uri: st.redirect, code: String(req.query.code), scope: 'read:accounts' }) });
    const acc = await fetchJson(`https://${st.inst}/api/v1/accounts/verify_credentials`, { headers: { authorization: 'Bearer ' + tok.access_token } });
    const mid = `${acc.id}@${st.inst}`;
    const u = get('SELECT * FROM users WHERE mastodon_id = ?', mid);
    if (u) { setSession(req, res, u.id); return res.redirect('/#/'); }
    const t = crypto.randomBytes(18).toString('hex');
    temp.set('mast:' + t, { mid, at: now(), suggest: String(acc.username || '').toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 30), name: clean(acc.display_name || acc.username, 50), acct: `@${acc.username}@${st.inst}` }, 30 * 60e3);
    res.redirect('/#/mastodon/' + t);
  } catch { res.redirect('/#/login?err=mastodon'); }
});
// ---------- log in with Discord ----------
// Works once the owner has added DISCORD_CLIENT_ID and the secret DISCORD_CLIENT_SECRET in Cloudflare.
// Kring only asks Discord for your user ID and name (scope "identify") – no e-mail, servers or messages.
const discordReady = () => !!(ENV.DISCORD_CLIENT_ID && ENV.DISCORD_CLIENT_SECRET);
app.get('/api/auth/discord/start', (req, res) => {
  if (!discordReady()) return res.redirect('/#/login?err=discord_off');
  if (limited('disc:' + req.ip, 20, 3600e3)) return res.redirect('/#/login?err=discord');
  const state = crypto.randomBytes(18).toString('hex'), redirect = originOf(req) + '/api/auth/discord/callback';
  temp.set('oauth:' + state, { provider: 'discord', redirect, at: now(), link: req.query.link === '1' && req.user ? req.user.id : null }, 15 * 60e3);
  res.set('Set-Cookie', `kring_oauth=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=900${req.secure ? '; Secure' : ''}`);
  res.redirect(`https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(ENV.DISCORD_CLIENT_ID)}&response_type=code&scope=identify&prompt=none&redirect_uri=${encodeURIComponent(redirect)}&state=${state}`);
});
app.get('/api/auth/discord/callback', async (req, res) => {
  const st = temp.get('oauth:' + String(req.query.state || ''));
  temp.del('oauth:' + String(req.query.state || ''));
  if (!st || st.provider !== 'discord' || cookie(req, 'kring_oauth') !== req.query.state || now() - st.at > 15 * 60e3 || !req.query.code) return res.redirect('/#/login?err=discord');
  try {
    const tokR = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: ENV.DISCORD_CLIENT_ID, client_secret: ENV.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: st.redirect }), signal: AbortSignal.timeout(10000) });
    const tok = await tokR.json(); if (!tok.access_token) throw new Error('token');
    const me = await (await fetch('https://discord.com/api/users/@me', { headers: { authorization: 'Bearer ' + tok.access_token }, signal: AbortSignal.timeout(10000) })).json();
    if (!me?.id) throw new Error('me');
    const did = String(me.id);
    if (st.link) { // link Discord to the account that is logged in
      if (get('SELECT 1 x FROM users WHERE discord_id = ? AND id != ?', did, st.link)) return res.redirect('/#/settings?err=discord_taken');
      run('UPDATE users SET discord_id = ? WHERE id = ?', did, st.link); return res.redirect('/#/settings?ok=discord');
    }
    const u = get('SELECT * FROM users WHERE discord_id = ?', did);
    if (u) { if (!accountRoom(req, u.id)) return res.redirect('/#/login?err=max_accounts'); setSession(req, res, u.id); notify(u.id, null, 'new_login', null, deviceName(req.get('user-agent')) + ' (Discord)'); return res.redirect('/#/'); }
    const t = crypto.randomBytes(18).toString('hex');
    temp.set('mast:' + t, { provider: 'discord', mid: did, at: now(), suggest: String(me.username || '').toLowerCase().replace(/[^a-z0-9._]/g, '').slice(0, 30), name: clean(me.global_name || me.username, 50), acct: `${me.username} (Discord)` }, 30 * 60e3);
    res.redirect('/#/mastodon/' + t);
  } catch { res.redirect('/#/login?err=discord'); }
});
app.delete('/api/me/discord', auth, (req, res) => { run('UPDATE users SET discord_id = NULL WHERE id = ?', req.user.id); res.json({ ok: true }); });
app.get('/api/auth/mastodon/pending/:t', (req, res) => {
  const p = temp.get('mast:' + req.params.t);
  if (!p || now() - p.at > 30 * 60e3) return fail(res, 404, 'not_found');
  res.json({ suggest: p.suggest, name: p.name, acct: p.acct });
});
app.post('/api/auth/mastodon/finish', async (req, res) => {
  const b = req.body || {}, p = temp.get('mast:' + String(b.t || ''));
  if (!p || now() - p.at > 30 * 60e3) return fail(res, 400, 'reset_invalid');
  if (limited('signup:' + req.ip, 5, 3600e3)) return fail(res, 429, 'too_many');
  const username = clean(b.username, 30).toLowerCase(), birthdate = clean(b.birthdate, 10);
  if (!/^[a-z0-9._]{3,30}$/.test(username) || /^[._]|[._]$|\.\./.test(username)) return fail(res, 400, 'bad_username');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate) || ageOf(birthdate) < 0) return fail(res, 400, 'bad_birthdate');
  if (ageOf(birthdate) < MIN_AGE) return fail(res, 400, 'too_young');
  if (!b.acceptTerms) return fail(res, 400, 'accept_terms');
  if (get('SELECT 1 x FROM users WHERE username = ?', username)) return fail(res, 409, 'username_taken');
  const displayName = clean(b.displayName, 50) || p.name || username;
  { const np = await checkName(username, displayName, ''); if (np) return fail(res, 400, np); }
  const nameCheck = await guard.checkText(`${username.replace(/[._]+/g, ' ')}. ${displayName}`);
  if (nameCheck.verdict !== 'ok') return fail(res, 400, 'name_not_allowed');
  const lang = LANGS.includes(b.lang) ? b.lang : 'en';
  const country = COUNTRY_CODES.has(String(b.country || '').toLowerCase()) ? String(b.country).toLowerCase() : null;
  if (!accountRoom(req, 0)) return fail(res, 400, 'max_accounts');
  const disc = p.provider === 'discord';
  if (disc && get('SELECT 1 x FROM users WHERE discord_id = ?', p.mid)) return fail(res, 409, 'username_taken');
  const r = run(`INSERT INTO users (username, email, display_name, pass_hash, birthdate, role, lang, country, mastodon_id, discord_id, created_at) VALUES (?, ?, ?, ?, ?, 'user', ?, ?, ?, ?, ?)`,
    username, (disc ? 'discord:' : 'mastodon:') + p.mid, displayName, await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 6), birthdate, lang, country, disc ? null : p.mid, disc ? p.mid : null, now());
  if (ageOf(birthdate) < 18) run('UPDATE users SET private = 1 WHERE id = ?', Number(r.lastInsertRowid));
  temp.del('mast:' + String(b.t));
  setSession(req, res, Number(r.lastInsertRowid));
  res.json({ ok: true });
});

// ---------- media (only for signed-in users who may see it) ----------
function mayLoadMedia(user, name) {
  if (!user) return false;
  if (name.endsWith('.bin')) return false; // encrypted files: only through the owner's data vault
  if (get('SELECT 1 x FROM users WHERE avatar = ? OR banner = ?', name, name)) return true;
  if (get('SELECT 1 x FROM users WHERE status LIKE ?', '%' + name + '%')) return true;
  if (get('SELECT 1 x FROM ads WHERE media = ? OR thumb = ?', name, name)) return true;
  if (get('SELECT 1 x FROM sounds WHERE file = ?', name)) return true;
  const p = get('SELECT * FROM posts WHERE media = ? OR thumb = ? OR media_alt = ?', name, name, name);
  if (!p) return false;
  if (isLocked(user, p) && !isMod(user)) return false;
  return canSee(user, p, null, { modBypass: true });
}

// ---------- admin / mod panel ----------
const admin = new Router();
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
  res.json({ users: rows.map((u) => ({ ...userOut(u), invitedBy: u.invited_by ? get('SELECT username FROM users WHERE id = ?', u.invited_by)?.username : null, invites: get('SELECT COUNT(*) n FROM users WHERE invited_by = ?', u.id).n, email: isOwner(req.user) ? u.email : undefined, recoveryEmail: isOwner(req.user) ? u.recovery_email : undefined, phone: isOwner(req.user) ? u.phone : undefined, role: u.role, createdAt: u.created_at, lastSeen: u.last_seen,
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
  // Mods can't give themselves (or other staff) a badge; only the owner can.
  if (!isOwner(req.user) && (u.id === req.user.id || u.role !== 'user')) return fail(res, 403, 'forbidden');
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
  if (role === 'mod') notifyMods2fa();
  modLog(req.user, 'role → ' + role, '@' + u.username);
  res.json({ ok: true });
});
admin.post('/users/:id/label', (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id)); if (!u) return fail(res, 404, 'not_found');
  const label = ['business', 'political', 'helper'].includes(req.body?.label) ? req.body.label : null;
  run('UPDATE users SET account_label = ? WHERE id = ?', label, u.id); modLog(req.user, 'account label → ' + (label || 'none'), '@' + u.username);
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
// Only the owner can make a password reset link (a mod could otherwise take over someone's account).
admin.post('/users/:id/reset-link', ownerOnly, (req, res) => {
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
    return { id: r.id, method: r.method || 'video', code: r.code, category: r.category, reason: r.reason, links: r.links, ai: r.note, createdAt: r.created_at, user: userOut(u),
      hasProof: !!r.video, docBlurred: !!r.doc_blurred, aiCheck: (() => { try { return JSON.parse(r.ai_check || 'null'); } catch { return null; } })(),
      followers: get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", r.user_id).n, ageDays: Math.floor((now() - u.created_at) / DAY) };
  }) });
});
admin.get('/verify/:id/:which', ownerOnly, async (req, res) => {
  if (!vaultOpen(req)) return fail(res, 403, 'vault_locked');
  const r = get('SELECT * FROM verify_requests WHERE id = ?', Number(req.params.id));
  if (r && r.status !== 'open') return fail(res, 404, 'not_found'); // only while the request is being decided
  const name = r && (req.params.which === 'video' ? r.video : req.params.which === 'doc' ? r.doc : null);
  if (!name) return fail(res, 404, 'not_found');
  const f = await loadDecrypted(ENV, await verifyKey(), name);
  if (!f) return fail(res, 404, 'not_found');
  modLog(req.user, 'opened verification ' + req.params.which, '@' + get('SELECT username FROM users WHERE id = ?', r.user_id)?.username);
  res.stream(new Response(f.bytes, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer', 'Content-Disposition': 'inline' } }));
});
admin.post('/verify/:id', ownerOnly, (req, res) => {
  const r = get("SELECT * FROM verify_requests WHERE id = ? AND status = 'open'", Number(req.params.id));
  if (!r) return fail(res, 404, 'not_found');
  removeFiles(r.video, r.doc, r.doc_blur);
  run('UPDATE verify_requests SET video = NULL, doc = NULL, doc_blur = NULL WHERE id = ?', r.id);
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
// ---------- User data vault: a full overview per user, owner only, behind an extra strong password ----------
// Private messages are never shown here (only counts); reported messages appear in Reports.
const strongPassword = (p) => typeof p === 'string' && p.length >= 14 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);
const vaultKey = (req) => 'vault:' + sha(cookie(req, 'kring_sid') || '');
const vaultOpen = (req) => !!temp.get(vaultKey(req));
admin.get('/vault', ownerOnly, (req, res) => res.json({ set: !!meta.get('vault_hash'), unlocked: vaultOpen(req) }));
admin.post('/vault/setup', ownerOnly, async (req, res) => {
  if (meta.get('vault_hash')) return fail(res, 409, 'vault_exists');
  if (!strongPassword(req.body?.password)) return fail(res, 400, 'weak_vault_password');
  meta.set('vault_hash', await bcrypt.hash(req.body.password, 12));
  temp.set(vaultKey(req), 1, 30 * 60e3);
  modLog(req.user, 'set up data vault', null);
  res.json({ ok: true });
});
admin.post('/vault/unlock', ownerOnly, async (req, res) => {
  const k = 'vaultfail:' + req.user.id, t = now(), fails = (buckets.get(k) || []).filter((x) => t - x < 30 * 60e3);
  if (fails.length >= 5) return fail(res, 429, 'too_many');
  const h = meta.get('vault_hash');
  if (!h || !(await bcrypt.compare(String(req.body?.password || ''), h))) { fails.push(t); buckets.set(k, fails); modLog(req.user, 'wrong data vault password', null); return fail(res, 401, 'wrong_password'); }
  buckets.delete(k);
  temp.set(vaultKey(req), 1, 30 * 60e3);
  modLog(req.user, 'opened data vault', null);
  res.json({ ok: true });
});
admin.post('/vault/lock', ownerOnly, (req, res) => { temp.del(vaultKey(req)); res.json({ ok: true }); });
admin.post('/vault/password', ownerOnly, async (req, res) => {
  if (!vaultOpen(req)) return fail(res, 403, 'vault_locked');
  if (!strongPassword(req.body?.password)) return fail(res, 400, 'weak_vault_password');
  meta.set('vault_hash', await bcrypt.hash(req.body.password, 12));
  modLog(req.user, 'changed data vault password', null);
  res.json({ ok: true });
});
function dossier(u) {
  const n = (sql, ...a) => get(sql, ...a).n;
  const i = algo.interests(u.id);
  return {
    account: { id: u.id, username: u.username, displayName: u.display_name, email: u.email, recoveryEmail: u.recovery_email, phone: u.phone, birthdate: u.birthdate, age: ageOf(u.birthdate),
      country: u.country, language: u.lang, role: u.role, verified: !!u.verified, verifiedLabel: u.verified_label, private: !!u.private, aiAccount: !!u.is_ai,
      plusUntil: u.plus_until, mastodon: u.mastodon_id, spotify: get('SELECT display_name FROM spotify_links WHERE user_id = ?', u.id)?.display_name || null,
      createdAt: u.created_at, lastSeen: u.last_seen, bio: u.bio, avatar: mediaUrl(u.avatar), banner: mediaUrl(u.banner),
      banned: isBanned(u) ? { until: u.banned_until, reason: u.ban_reason } : null,
      discord: u.discord_id || null, label: u.account_label || null, botScore: u.bot_score ?? null,
      signupIp: u.signup_ip || null, lastIp: u.last_ip || null, lastIpAt: u.last_ip_at || null,
      sessions: all('SELECT created_at, ua, ip, country FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 20', u.id, now()).map((x) => ({ at: x.created_at, device: x.ua, ip: x.ip, country: x.country })),
      sameIpAccounts: u.last_ip ? all('SELECT username FROM users WHERE id != ? AND (last_ip = ? OR signup_ip = ?) LIMIT 20', u.id, u.last_ip, u.last_ip).map((x) => x.username) : [] },
    consent: { statistics: !!u.consent_analytics, personalisedAds: !!u.consent_ads, chronologicalFeed: !!u.chrono_feed, interestsResetAt: u.interests_reset || null },
    activity: {
      posts: n("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND kind = 'photo'", u.id), spins: n("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND kind = 'reel'", u.id),
      moments: n("SELECT COUNT(*) n FROM posts WHERE user_id = ? AND kind = 'moment'", u.id), comments: n('SELECT COUNT(*) n FROM comments WHERE user_id = ?', u.id),
      likesGiven: n('SELECT COUNT(*) n FROM likes WHERE user_id = ?', u.id), likesReceived: n('SELECT COUNT(*) n FROM likes l JOIN posts p ON p.id = l.post_id WHERE p.user_id = ?', u.id),
      reposts: n('SELECT COUNT(*) n FROM reposts WHERE user_id = ?', u.id), saves: n('SELECT COUNT(*) n FROM saves WHERE user_id = ?', u.id),
      followers: n("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", u.id), following: n("SELECT COUNT(*) n FROM follows WHERE follower_id = ? AND status = 'accepted'", u.id),
      messagesSent: n('SELECT COUNT(*) n FROM messages WHERE from_id = ?', u.id), spinsWatched: n('SELECT COUNT(*) n FROM views WHERE user_id = ?', u.id),
      watchMinutes: Math.round(n('SELECT COALESCE(SUM(ms), 0) n FROM views WHERE user_id = ?', u.id) / 60000),
      circles: n('SELECT COUNT(*) n FROM circles WHERE owner_id = ?', u.id), albums: n('SELECT COUNT(*) n FROM album_members WHERE user_id = ?', u.id),
    },
    interests: { topics: i.tags, countries: i.countries, closestPeople: i.people.map((x) => ({ ...userOut(get('SELECT * FROM users WHERE id = ?', x.id)), score: x.score })).filter((x) => x.id) },
    safety: {
      strikes30d: strikes(u.id), warnings: all('SELECT reason, created_at FROM warnings WHERE user_id = ? ORDER BY id DESC LIMIT 20', u.id),
      reportsAgainst: all('SELECT target_type, reason, status, decision, created_at FROM reports WHERE author_id = ? ORDER BY id DESC LIMIT 20', u.id),
      reportsMade: n('SELECT COUNT(*) n FROM reports WHERE reporter_id = ?', u.id), appeals: all('SELECT target_type, status, created_at FROM appeals WHERE user_id = ? ORDER BY id DESC LIMIT 10', u.id),
      blockedBy: n('SELECT COUNT(*) n FROM blocks WHERE blocked_id = ?', u.id), modLog: all("SELECT actor_name, action, details, created_at FROM mod_log WHERE target = ? ORDER BY id DESC LIMIT 20", '@' + u.username),
    },
    recentPosts: all('SELECT * FROM posts WHERE user_id = ? ORDER BY created_at DESC LIMIT 12', u.id).map((p) => ({ id: p.id, kind: p.kind, caption: p.caption, status: p.status, audience: p.audience, country: p.country, createdAt: p.created_at, thumb: mediaUrl(p.is_video ? p.thumb : p.media) })),
    recentComments: all('SELECT text, status, created_at FROM comments WHERE user_id = ? ORDER BY id DESC LIMIT 10', u.id),
  };
}
admin.get('/users/:id/dossier', ownerOnly, (req, res) => {
  if (!vaultOpen(req)) return fail(res, 403, 'vault_locked');
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return fail(res, 404, 'not_found');
  modLog(req.user, 'viewed user data', '@' + u.username);
  res.json(dossier(u));
});
// Algorithm report: what For you has learned about this person. Rebuilt every 24 hours (owner only, behind the vault).
function buildReport(userId) {
  let prev = null; try { prev = JSON.parse(get('SELECT data FROM algo_reports WHERE user_id = ?', userId)?.data || 'null'); } catch {}
  const r = algo.report(userId, prev);
  run('INSERT OR REPLACE INTO algo_reports (user_id, data, created_at) VALUES (?, ?, ?)', userId, JSON.stringify(r), now());
  return r;
}
admin.get('/users/:id/algo-report', ownerOnly, (req, res) => {
  if (!vaultOpen(req)) return fail(res, 403, 'vault_locked');
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id)); if (!u) return fail(res, 404, 'not_found');
  const row = get('SELECT data, created_at FROM algo_reports WHERE user_id = ?', u.id);
  const fresh = req.query.refresh === '1' || !row || now() - row.created_at > DAY;
  modLog(req.user, 'viewed algorithm report', '@' + u.username);
  const r = fresh ? buildReport(u.id) : JSON.parse(row.data);
  res.json({ ...r, nextAt: (fresh ? now() : row.created_at) + DAY });
});
// AI Analyst: a short summary of one user's overview (contact details are left out before it goes to the AI).
admin.post('/users/:id/dossier/ai', ownerOnly, async (req, res) => {
  if (!vaultOpen(req)) return fail(res, 403, 'vault_locked');
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return fail(res, 404, 'not_found');
  const d = dossier(u);
  const { email, recoveryEmail, phone, birthdate, avatar, banner, ...acc } = d.account;
  const summary = await team.llm('You are AI Analyst for the social app Kring. Summarise this user for the owner in Dutch: 4-6 short bullet points starting with "- ". Mention activity, interests, safety concerns (strikes, reports) and anything that needs attention. Be neutral and factual.',
    JSON.stringify({ ...d, account: acc }).slice(0, 12000), false);
  team.log('analyst', 'user summary', '@' + u.username, null);
  res.json({ summary: summary || null });
});
admin.get('/ai-reports', ownerOnly, (req, res) => res.json({ reports: all('SELECT day, summary, stats FROM ai_reports ORDER BY id DESC LIMIT 30') }));
// Ads (owner only)
admin.get('/ads', ownerOnly, (req, res) => res.json({ ads: all('SELECT * FROM ads ORDER BY id DESC').map((a) => ({ ...a, media: mediaUrl(a.media), thumb: mediaUrl(a.thumb) })) }));
admin.post('/ads', ownerOnly, needBusiness, upload({ maxMb: 60 }), async (req, res) => {
  const f = req.file, b = req.body || {};
  const advertiser = clean(b.advertiser, 60);
  if (!f || !advertiser) return fail(res, 400, 'bad_request');
  const link = clean(b.link, 500);
  if (link && !/^https?:\/\/[^\s]+$/.test(link)) return fail(res, 400, 'bad_link');
  try {
    const isVideo = /^video\//.test(f.type);
    let out;
    if (isVideo) {
      let buf = await f.arrayBuffer(); const ext = videoExt(buf); if (!ext) throw new Error('bad'); if (ext === 'mp4') buf = stripMp4Meta(buf);
      let thumb = null;
      if (req.files.thumb?.[0]) thumb = await media.store(ENV, cleanJpeg(await req.files.thumb[0].arrayBuffer()).bytes, 'jpg');
      out = { media: await media.store(ENV, buf, ext), thumb, width: Number(b.width) || null, height: Number(b.height) || null };
    } else out = await storeJpeg(f);
    const codes = (s) => clean(s, 400).toLowerCase().split(/[\s,]+/).filter(Boolean).join(',');
    run(`INSERT INTO ads (advertiser, caption, media, thumb, is_video, width, height, link_url, cta, countries, langs, placement, start_at, end_at, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`, advertiser, clean(b.caption, 500), out.media, out.thumb || null, isVideo ? 1 : 0, out.width, out.height,
      link || null, clean(b.cta, 30) || 'Learn more', codes(b.countries), codes(b.langs), ['feed', 'reels', 'both'].includes(b.placement) ? b.placement : 'both',
      Number(b.startAt) || null, Number(b.endAt) || null, now());
    modLog(req.user, 'created ad', advertiser);
    res.json({ ok: true });
  } catch { fail(res, 400, 'bad_media'); }
});
admin.post('/ads/:id', ownerOnly, (req, res) => {
  run('UPDATE ads SET active = ? WHERE id = ?', req.body?.active ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});
admin.delete('/ads/:id', ownerOnly, (req, res) => {
  const a = get('SELECT * FROM ads WHERE id = ?', Number(req.params.id));
  if (a) { run('DELETE FROM ads WHERE id = ?', a.id); removeFiles(a.media, a.thumb); modLog(req.user, 'deleted ad', a.advertiser); }
  res.json({ ok: true });
});
// Kring Sounds: only upload music you made yourself or that is royalty-free (for example CC0).
admin.post('/sounds', upload({ maxMb: 15, accept: /^audio\// }), async (req, res) => {
  const f = req.file, b = req.body || {};
  if (!f || !clean(b.title, 80)) return fail(res, 400, 'bad_request');
  const buf = await f.arrayBuffer();
  const ext = audioExt(buf, f.type);
  if (!ext) return fail(res, 400, 'bad_media');
  const file = await media.store(ENV, buf, ext);
  run('INSERT INTO sounds (title, artist, file, duration, license, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', clean(b.title, 80), clean(b.artist, 80), file, Math.max(0, Math.min(600, Number(b.duration) || 0)) || null, clean(b.license, 120) || null, req.user.id, now());
  modLog(req.user, 'added sound', clean(b.title, 80));
  res.json({ ok: true });
});
admin.delete('/sounds/:id', (req, res) => {
  const s = get('SELECT * FROM sounds WHERE id = ?', Number(req.params.id));
  if (s) { run('DELETE FROM sounds WHERE id = ?', s.id); removeFiles(s.file); modLog(req.user, 'deleted sound', s.title); }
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
// Anonymous insights that may be sold or shared: only counts for large groups, never anything about one person.
// Only adults who allowed statistics; groups smaller than INSIGHT_MIN people are left out.
const INSIGHT_MIN = 50;
admin.get('/business', ownerOnly, (req, res) => res.json({ business: business(), raw: (() => { try { return JSON.parse(meta.get('business') || 'null'); } catch { return null; } })() }));
admin.post('/business', ownerOnly, (req, res) => {
  const b = req.body || {}, kvk = String(b.kvk || '').replace(/\D/g, '');
  if (kvk && kvk.length !== 8) return fail(res, 400, 'bad_kvk');
  const btw = String(b.btw || '').toUpperCase().replace(/[\s.]/g, '');
  if (btw && !/^NL\d{9}B\d{2}$/.test(btw)) return fail(res, 400, 'bad_btw');
  const v = { name: clean(b.name, 80), kvk, btw, address: clean(b.address, 160), email: clean(b.email, 120) };
  if (kvk && !v.name) return fail(res, 400, 'bad_request');
  meta.set('business', JSON.stringify(v)); modLog(req.user, kvk ? 'business details saved (KVK ' + kvk + ')' : 'business details cleared', '');
  res.json({ ok: true, business: business() });
});
admin.get('/insights', ownerOnly, needBusiness, (req, res) => {
  const band = (a) => (a < 25 ? '18-24' : a < 35 ? '25-34' : '35+');
  const users = all("SELECT id, birthdate, country FROM users WHERE consent_analytics = 1 AND is_ai = 0 AND (banned_until IS NULL OR banned_until < ?) ORDER BY last_seen DESC LIMIT 3000", now()).filter((u) => ageOf(u.birthdate) >= 18);
  const groups = new Map();
  for (const u of users) {
    const k = band(ageOf(u.birthdate)) + '|' + (u.country || '??');
    if (!groups.has(k)) groups.set(k, { ids: [], tags: new Map() });
    groups.get(k).ids.push(u.id);
  }
  const out = [];
  for (const [k, g] of groups) {
    if (g.ids.length < INSIGHT_MIN) continue;
    for (const id of g.ids) for (const x of algo.interests(id).tags) g.tags.set(x.tag, (g.tags.get(x.tag) || 0) + 1);
    const [age, country] = k.split('|');
    // a topic is only listed when at least INSIGHT_MIN/5 people in the group share it
    out.push({ age, country, people: g.ids.length, topics: [...g.tags].filter(([, n]) => n >= INSIGHT_MIN / 5).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([tag, n]) => ({ tag, share: Math.round((n / g.ids.length) * 100) })) });
  }
  out.sort((x, y) => y.people - x.people);
  if (req.query.format === 'csv') {
    const rows = [['age', 'country', 'people', 'top_topics'], ...out.map((g) => [g.age, g.country, g.people, g.topics.map((x) => `#${x.tag} ${x.share}%`).join('; ')])];
    res.set('Content-Type', 'text/csv; charset=utf-8'); res.set('Content-Disposition', 'attachment; filename="kring-insights.csv"');
    return res.send(rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n'));
  }
  res.json({ groups: out, minGroup: INSIGHT_MIN, consenting: users.length });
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
  const regions = all("SELECT country || ' · ' || region k, COUNT(DISTINCT visitor) n FROM stats_views WHERE day >= ? AND region IS NOT NULL AND region != '' GROUP BY country, region ORDER BY n DESC LIMIT 10", from);
  // Interests: only from people who allowed statistics, and only as totals – never per person.
  const since = now() - days * DAY, tagCount = new Map(), likedCountries = new Map();
  for (const r of all(`SELECT p.caption, p.country FROM (
      SELECT post_id FROM likes WHERE created_at > ? AND user_id IN (SELECT id FROM users WHERE consent_analytics = 1 AND is_ai = 0)
      UNION ALL SELECT post_id FROM saves WHERE created_at > ? AND user_id IN (SELECT id FROM users WHERE consent_analytics = 1 AND is_ai = 0)
      UNION ALL SELECT post_id FROM reposts WHERE created_at > ? AND user_id IN (SELECT id FROM users WHERE consent_analytics = 1 AND is_ai = 0)
    ) x JOIN posts p ON p.id = x.post_id LIMIT 20000`, since, since, since)) {
    for (const t of algo.tagsOf(r.caption)) tagCount.set(t, (tagCount.get(t) || 0) + 1);
    if (r.country) likedCountries.set(r.country, (likedCountries.get(r.country) || 0) + 1);
  }
  const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => ({ k, n }));
  const engagement = { likes: get('SELECT COUNT(*) n FROM likes WHERE created_at > ?', since).n, comments: get('SELECT COUNT(*) n FROM comments WHERE created_at > ?', since).n,
    reposts: get('SELECT COUNT(*) n FROM reposts WHERE created_at > ?', since).n, commentLikes: get('SELECT COUNT(*) n FROM comment_likes WHERE created_at > ?', since).n,
    watchedSpins: get('SELECT COUNT(*) n FROM views WHERE created_at > ? AND completed = 1', since).n };
  res.json({ days, from, perDay, pages, devices, countries, regions, langs, interests: top(tagCount), likedCountries: top(likedCountries), engagement, consent: { yes: consenting, total } });
});
// ---------- AI Curator: real spins for the AI accounts ----------
// Short, free-to-use videos (public domain, CC0, CC BY, CC BY-SA) from Wikimedia Commons, with the maker credited.
// Copyrighted videos (YouTube, TikTok, films, music videos) are never used. Every video is checked by AI Guardian first,
// stored in the EU like everything else, and marked as posted by an AI account.
const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const CURATE_CATS = ['Videos of cats', 'Videos of dogs', 'Videos of kittens', 'Videos of horses', 'Videos of goats', 'Videos of ducks', 'Videos of waterfalls', 'Time-lapse videos', 'Videos of fireworks', 'Videos of snow', 'Videos of trains', 'Videos of skateboarding', 'Videos of surfing', 'Videos of street performers', 'Videos of cooking', 'Videos of juggling', 'Drone videos', 'Videos of sunsets', 'Videos of rain', 'Home movies',
  'Aerial videos', 'Time-lapse videos of clouds', 'Time-lapse videos of cities', 'Videos of beaches', 'Videos of mountains', 'Videos of forests', 'Videos of rivers', 'Videos of lakes', 'Videos of the ocean', 'Videos of waves',
  'Videos of birds in flight', 'Videos of butterflies', 'Videos of fish', 'Videos of cows', 'Videos of sheep', 'Videos of squirrels', 'Videos of rabbits', 'Videos of elephants', 'Videos of penguins', 'Videos of seals',
  'Videos of Amsterdam', 'Videos of Paris', 'Videos of Berlin', 'Videos of London', 'Videos of Rome', 'Videos of Barcelona', 'Videos of Venice', 'Videos of Prague', 'Videos of Vienna', 'Videos of Lisbon',
  'Videos of cycling', 'Videos of football', 'Videos of skiing', 'Videos of parkour', 'Videos of BMX', 'Videos of dance', 'Videos of concerts', 'Videos of festivals', 'Videos of carnivals', 'Videos of markets',
  'Videos of trams', 'Videos of airplanes', 'Videos of ships', 'Videos of cars', 'Videos of motorcycles', 'Videos of rockets', 'Videos of lightning', 'Videos of volcanoes', 'Videos of auroras', 'Videos of night skies'];
// Extra-fun categories that young people like most; the curator picks from these more often.
const FUN_CATS = ['Videos of dogs', 'Videos of cats', 'Videos of kittens', 'Videos of puppies', 'Videos of skateboarding', 'Videos of parkour', 'Videos of BMX', 'Videos of trampolining', 'Videos of breakdancing', 'Videos of dance',
  'Videos of fireworks', 'Videos of roller coasters', 'Videos of slow motion', 'Slow motion videos', 'Videos of motocross', 'Videos of drifting', 'Videos of snowboarding', 'Videos of surfing', 'Videos of street performers', 'Videos of juggling',
  'Videos of otters', 'Videos of red pandas', 'Videos of foxes', 'Videos of meerkats', 'Videos of parrots', 'Videos of penguins', 'Videos of seals', 'Videos of goats', 'Videos of dominoes', 'Videos of soap bubbles',
  'Videos of rockets', 'Videos of lightning', 'Videos of auroras', 'Drone videos', 'Time-lapse videos of cities', 'Videos of hot air balloons', 'Videos of kites', 'Videos of fire', 'Videos of chemistry experiments', 'Videos of magic tricks'];
const BORING = /\b(sinwar|hamas|hezbollah|army|military|soldier|war|missile|weapon|gun|protest|riot|president|minister|politic|election|funeral|memorial|attack|terror|balikatan|test|demo|lecture|interview|screencast|screen ?recording|tutorial|slideshow|presentation|webinar|conference|speech|press|parliament|surgery|medical|animation of|diagram|simulation|chart|graph|map of|microscop|x-ray|ultrasound|scan)\b/i;
const UA = { 'user-agent': 'KringCurator/1.0 (https://kring.kringapp.workers.dev; European social app) fetch-for-repost' };
const FREE = /^(public domain|pd|cc0|cc by(-sa)? [0-9.]+( [a-z]{2,3})?|cc-by(-sa)?-[0-9.]+)$/i;
const stripTags = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
async function getBytes(url, maxMb) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) return null;
  if (Number(r.headers.get('content-length') || 0) > maxMb * 1048576) return null;
  const b = new Uint8Array(await r.arrayBuffer());
  return b.length > maxMb * 1048576 ? null : b;
}
// ---------- Pexels: free, high-quality HD videos (needs the PEXELS_API_KEY secret) ----------
// Pexels videos may be used for free; Kring always names the maker and Pexels under the spin.
const PEXELS_QUERIES = ['skateboarding', 'parkour', 'dog playing', 'funny cat', 'puppy', 'kitten', 'street dance', 'surfing', 'snowboarding', 'fireworks', 'neon city night', 'drone beach', 'waterfall',
  'slow motion water splash', 'bmx', 'basketball trick', 'football freestyle', 'roller coaster', 'festival crowd', 'northern lights', 'sunset timelapse', 'cooking food', 'pizza', 'ice cream', 'aquarium',
  'jellyfish', 'horse running', 'motocross', 'drift car', 'tokyo street', 'amsterdam', 'paris night', 'lightning storm', 'paint mixing', 'satisfying', 'sand art', 'skate park', 'beach volleyball',
  'skiing', 'rock climbing', 'hot air balloon', 'otter', 'penguin', 'fox', 'concert lights', 'graffiti artist', 'coffee latte art', 'ocean waves', 'mountain bike', 'trampoline', 'friends laughing',
  'city timelapse', 'rain window', 'autumn leaves', 'snow forest', 'space', 'bubbles', 'dj', 'basketball dunk', 'gaming setup'];
async function curatePexels(ais) {
  const key = ENV.PEXELS_API_KEY; if (!key) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const q = PEXELS_QUERIES[Math.floor(Math.random() * PEXELS_QUERIES.length)];
    let vids = [];
    try {
      const r = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&orientation=portrait&size=medium&per_page=40&page=${1 + Math.floor(Math.random() * 4)}`, { headers: { Authorization: key }, signal: AbortSignal.timeout(15000) });
      if (r.status === 401 || r.status === 403) { team.log('curator', 'Pexels key refused', '', String(r.status)); return null; }
      vids = (await r.json())?.videos || [];
    } catch { continue; }
    vids.sort(() => Math.random() - 0.5);
    for (const v of vids) {
      const dur = Number(v.duration) || 0;
      if (dur < 5 || dur > 40 || get('SELECT 1 x FROM curated WHERE source = ?', 'pexels:' + v.id)) continue;
      const files = (v.video_files || []).filter((f) => f.file_type === 'video/mp4' && f.width && f.height && f.height >= f.width);
      const file = files.filter((f) => f.height >= 1280 && f.height <= 1920).sort((a, b) => a.height - b.height)[0] || files.filter((f) => f.height >= 720 && f.height < 1280).sort((a, b) => b.height - a.height)[0];
      if (!file || !v.image) continue;
      run('INSERT OR IGNORE INTO curated (source, created_at) VALUES (?, ?)', 'pexels:' + v.id, now());
      const thumbB = await getBytes(v.image, 4).catch(() => null); if (!thumbB) continue;
      let thumbJ; try { thumbJ = cleanJpeg(thumbB.buffer); } catch { continue; }
      const title = decodeURIComponent(String(v.url || '').split('/video/')[1] || q).replace(/-\d+\/?$/, '').replace(/[-/]+/g, ' ').trim() || q;
      if (BORING.test(title)) continue;
      const check = await guard.checkImages([thumbJ.bytes], title);
      if (check.verdict !== 'ok') { team.log('guardian', 'curator skipped a video', title, check.note); continue; }
      const vid = await getBytes(file.link, 40).catch(() => null);
      if (!vid || videoExt(vid.buffer) !== 'mp4') continue;
      const credit = `${String(v.user?.name || 'unknown').slice(0, 60)} · Pexels`;
      const who = ais[Math.floor(Math.random() * ais.length)];
      const cap = await team.llm(`You write the caption for a short video on the social app Kring, posted by ${who.display_name} (@${who.username}), an AI account. Write ONE short, fun, natural caption in ${who.lang === 'nl' ? 'Dutch' : 'English'} (max 120 characters) with 1–3 fitting hashtags. No quotes, no emoji spam, don't claim you filmed it. Answer ONLY JSON {"caption":"…"}`, `Video: ${title}. Topic: ${q}.`, true, 15000).catch(() => null);
      const caption = String(cap?.caption || '').slice(0, 200) || `${title} #${q.split(' ')[0]}`;
      const mediaName = await media.store(ENV, vid, 'mp4'), thumbName = await media.store(ENV, thumbJ.bytes, 'jpg');
      const id = Number(run(`INSERT INTO posts (user_id, kind, caption, media, thumb, width, height, duration, is_video, audience, status, ai_generated, ai_detected, credit, created_at)
        VALUES (?, 'reel', ?, ?, ?, ?, ?, ?, 1, 'public', 'ready', 0, ?, ?, ?)`, who.id, caption, mediaName, thumbName, file.width, file.height, dur, check.ai ?? null, credit, now()).lastInsertRowid);
      run('UPDATE curated SET post_id = ? WHERE source = ?', id, 'pexels:' + v.id);
      const ci = await classifyPost(get('SELECT * FROM posts WHERE id = ?', id)).catch(() => null);
      if (ci && (!ci.youth_ok || (ci.fun && ci.fun < 5))) { run('DELETE FROM posts WHERE id = ?', id); media.remove(ENV, mediaName, thumbName); team.log('curator', 'curator dropped an unsuitable video', title, ci.description); continue; }
      team.log('curator', 'AI account posted a spin', '@' + who.username, `${title} (${credit})`);
      return { ok: true, postId: id, title, credit, by: who.username };
    }
  }
  return null;
}
async function curateSpin({ force = false } = {}) {
  const ais = all("SELECT * FROM users WHERE is_ai = 1 AND username != 'weetjes' AND (banned_until IS NULL OR banned_until < ?)", now());
  if (!ais.length) return { ok: false, why: 'no AI accounts' };
  // With a Pexels key most spins come from Pexels (sharper, more fun); Wikimedia Commons stays as a backup.
  if (ENV.PEXELS_API_KEY && Math.random() < 0.8) { const r = await curatePexels(ais).catch(() => null); if (r) return r; }
  for (let attempt = 0; attempt < 7; attempt++) {
    const list = Math.random() < 0.65 ? FUN_CATS : CURATE_CATS, cat = list[Math.floor(Math.random() * list.length)];
    const q = `${COMMONS}?action=query&format=json&formatversion=2&generator=categorymembers&gcmtype=file&gcmlimit=50&gcmsort=timestamp&gcmdir=${Math.random() < 0.5 ? 'asc' : 'desc'}&gcmtitle=${encodeURIComponent('Category:' + cat)}&prop=videoinfo&viprop=url|size|mime|derivatives|extmetadata&viurlwidth=640`;
    let pages = [];
    try { pages = (await (await fetch(q, { headers: UA, signal: AbortSignal.timeout(15000) })).json())?.query?.pages || []; } catch { continue; }
    pages.sort(() => Math.random() - 0.5);
    for (const p of pages) {
      const v = p.videoinfo?.[0]; if (!v) continue;
      const lic = stripTags(v.extmetadata?.LicenseShortName?.value);
      const dur = Number(v.duration) || 0;
      if (!FREE.test(lic) || dur < 5 || dur > 60 || /^File:A-[A-Z]/.test(p.title) || BORING.test(p.title)) continue; // skip science-paper clips and dull stuff
      if (Math.max(Number(v.width) || 0, Number(v.height) || 0) < 1000) continue; // good quality only: the original must be at least ~720p
      if (get('SELECT 1 x FROM curated WHERE source = ?', 'commons:' + p.title)) continue;
      const der = v.derivatives || [];
      // Sharpest version that stays a reasonable size: 1080p for short clips, else 720p, else 480p.
      const pick = (k) => der.find((d) => d.transcodekey === k);
      const webm = (dur <= 25 && pick('1080p.vp9.webm')) || pick('720p.vp9.webm') || pick('480p.vp9.webm');
      const mov = der.find((d) => d.transcodekey === '360p.mpeg4.mov');
      if (!webm || !v.thumburl) continue;
      run('INSERT OR IGNORE INTO curated (source, created_at) VALUES (?, ?)', 'commons:' + p.title, now());
      const thumbB = await getBytes(v.thumburl, 2).catch(() => null); if (!thumbB) continue;
      let thumbJ; try { thumbJ = cleanJpeg(thumbB.buffer); } catch { continue; }
      const title = p.title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');
      const check = await guard.checkImages([thumbJ.bytes], title);
      if (check.verdict !== 'ok') { team.log('guardian', 'curator skipped a video', title, check.note); continue; }
      let vid = await getBytes(webm.src, 40).catch(() => null);
      if (!vid && webm.transcodekey !== '480p.vp9.webm' && pick('480p.vp9.webm')) vid = await getBytes(pick('480p.vp9.webm').src, 40).catch(() => null);
      if (!vid || videoExt(vid.buffer) !== 'webm') continue;
      const alt = mov ? await getBytes(mov.src, 25).catch(() => null) : null;
      const artist = stripTags(v.extmetadata?.Artist?.value).slice(0, 60) || 'unknown';
      const credit = `${artist} · ${lic} · Wikimedia Commons`;
      const who = ais[Math.floor(Math.random() * ais.length)];
      let caption = null;
      const cap = await team.llm(`You write the caption for a short video on the social app Kring, posted by ${who.display_name} (@${who.username}), an AI account. Write ONE short, fun, natural caption in ${who.lang === 'nl' ? 'Dutch' : 'English'} (max 120 characters) with 1–3 fitting hashtags. No quotes, no emoji spam, don't claim you filmed it. Answer ONLY JSON {"caption":"…"}`, `Video title: ${title}. Category: ${cat}.`, true, 15000).catch(() => null);
      caption = String(cap?.caption || '').slice(0, 200) || `${title} #${cat.replace(/^Videos of |\s+/g, '').toLowerCase()}`;
      const mediaName = await media.store(ENV, vid, 'webm');
      const altName = alt && videoExt(alt.buffer) === 'mp4' ? await media.store(ENV, alt, 'mp4') : null;
      const thumbName = await media.store(ENV, thumbJ.bytes, 'jpg');
      const w = webm.width || thumbJ.width || 480, h = webm.height || thumbJ.height || 480;
      const id = run(`INSERT INTO posts (user_id, kind, caption, media, media_alt, thumb, width, height, duration, is_video, audience, status, ai_generated, ai_detected, credit, created_at)
        VALUES (?, 'reel', ?, ?, ?, ?, ?, ?, ?, 1, 'public', 'ready', 0, ?, ?, ?)`, who.id, caption, mediaName, altName, thumbName, w, h, dur, check.ai ?? null, credit, now()).lastInsertRowid;
      run('UPDATE curated SET post_id = ? WHERE source = ?', Number(id), 'commons:' + p.title);
      // File it right away; anything that is not fun for young people (news, war, politics…) is taken down again.
      const ci = await classifyPost(get('SELECT * FROM posts WHERE id = ?', Number(id))).catch(() => null);
      if (ci && (!ci.youth_ok || (ci.fun && ci.fun < 6))) { run('DELETE FROM posts WHERE id = ?', Number(id)); media.remove(ENV, mediaName, thumbName, ...(altName ? [altName] : [])); team.log('curator', 'curator dropped an unsuitable video', title, ci.description); continue; }
      team.log('curator', 'AI account posted a spin', '@' + who.username, `${title} (${credit})`);
      return { ok: true, postId: Number(id), title, credit, by: who.username };
    }
  }
  return { ok: false, why: 'nothing suitable found this time' };
}
admin.post('/curate', ownerOnly, async (req, res) => {
  const n = Math.max(1, Math.min(8, Number(req.body?.count) || 1)), out = [];
  for (let i = 0; i < n; i++) out.push(await curateSpin({ force: true }).catch(() => ({ ok: false })));
  const ok = out.filter((x) => x.ok);
  res.json({ ok: ok.length > 0, posted: ok.length, by: ok[0]?.by, title: ok[0]?.title, items: ok.map((x) => ({ by: x.by, title: x.title })) });
});
// ---------- algorithm health from real data + A/B test ----------
function algoMetrics(days = 14) {
  const since = now() - days * DAY, out = { A: null, B: null, daily: [] };
  for (const g of ['A', 'B']) {
    const par = g === 'B' ? 1 : 0;
    const v = get(`SELECT COUNT(*) n, SUM(v.completed) done, SUM(v.skipped) skips, AVG(v.ms) ms, SUM(v.loops) loops, COUNT(DISTINCT v.user_id) people FROM views v JOIN posts p ON p.id = v.post_id
      WHERE v.created_at > ? AND v.user_id % 2 = ? AND p.user_id != v.user_id`, since, par);
    // Only count likes/saves/shares on posts the person actually saw (a view), so the rates stay per view.
    const onViewed = (table, extra = '') => get(`SELECT COUNT(*) n FROM views v JOIN posts p ON p.id = v.post_id WHERE v.created_at > ? AND v.user_id % 2 = ? AND p.user_id != v.user_id
      AND EXISTS (SELECT 1 FROM ${table} x WHERE x.user_id = v.user_id AND x.post_id = v.post_id ${extra})`, since, par).n;
    const likes = onViewed('likes'), saves = onViewed('saves'), shares = onViewed('interactions', "AND x.kind = 'share'");
    const reels = get('SELECT COUNT(*) n, SUM(v.completed) done, SUM(v.skipped) skips FROM views v JOIN posts p ON p.id = v.post_id WHERE v.created_at > ? AND v.user_id % 2 = ? AND p.is_video = 1', since, par);
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
    out[g] = { people: v.people, views: v.n, likeRate: pct(likes, v.n), saveRate: pct(saves, v.n), shareRate: pct(shares, v.n), spinCompletion: pct(reels.done || 0, reels.n), skipRate: pct(reels.skips || 0, reels.n), avgWatchS: v.ms ? Math.round(v.ms / 100) / 10 : null, rewatches: v.loops || 0 };
  }
  for (let d = days - 1; d >= 0; d--) {
    const from = now() - (d + 1) * DAY, to = now() - d * DAY;
    const v = get('SELECT COUNT(*) n, SUM(skipped) s FROM views WHERE created_at > ? AND created_at <= ?', from, to);
    const l = get('SELECT COUNT(*) n FROM views v WHERE v.created_at > ? AND v.created_at <= ? AND EXISTS (SELECT 1 FROM likes x WHERE x.user_id = v.user_id AND x.post_id = v.post_id)', from, to).n;
    out.daily.push({ day: new Date(to).toISOString().slice(5, 10), views: v.n, likeRate: v.n ? Math.round((l / v.n) * 1000) / 10 : 0, skipRate: v.n ? Math.round(((v.s || 0) / v.n) * 1000) / 10 : 0 });
  }
  let a = {}, b = null; try { a = JSON.parse(meta.get('algo_a') || '{}'); b = JSON.parse(meta.get('algo_b') || 'null'); } catch {}
  return { ...out, weights: { A: a, B: b }, since: meta.get('algo_b_since') ? Number(meta.get('algo_b_since')) : null, auto: meta.get('algo_auto') !== 'off', history: JSON.parse(meta.get('algo_history') || '[]') };
}
const ALGO_KEYS = { topic: [0, 4], close: [0, 3], interest: [0, 3], quality: [0, 3], picked: [0, 1.5], seen: [0, 1], freshH: [6, 336] };
const cleanWeights = (w) => { const o = {}; for (const [k, [lo, hi]] of Object.entries(ALGO_KEYS)) if (w && w[k] !== undefined && w[k] !== '' && Number.isFinite(Number(w[k]))) o[k] = Math.max(lo, Math.min(hi, Number(w[k]))); return o; };
// ---------- automatic tuning (AI Analyst) ----------
// Every day: if no test runs, try a small change to one weight on half of the users. After at least 5 days and enough
// views in both groups, keep B only if it is clearly better (score per view, significant); otherwise drop it. Then try the next.
const DEFAULT_W = { topic: 1.8, close: 0.5, interest: 1.4, quality: 0.8, picked: 1, seen: 0.15, freshH: 72 };
const MIN_VIEWS = 300;
function groupStats(par, since) {
  const v = get(`SELECT COUNT(*) n, SUM(v.skipped) sk, SUM(v.completed) done FROM views v JOIN posts p ON p.id = v.post_id WHERE v.created_at > ? AND v.user_id % 2 = ? AND p.user_id != v.user_id`, since, par);
  const pos = get(`SELECT COUNT(*) n FROM views v JOIN posts p ON p.id = v.post_id WHERE v.created_at > ? AND v.user_id % 2 = ? AND p.user_id != v.user_id
    AND (EXISTS (SELECT 1 FROM likes x WHERE x.user_id = v.user_id AND x.post_id = v.post_id) OR EXISTS (SELECT 1 FROM saves x WHERE x.user_id = v.user_id AND x.post_id = v.post_id) OR v.completed = 1 OR v.loops > 0)`, since, par).n;
  // "good view" = liked, saved, watched to the end or watched again; "bad view" = skipped within 2 seconds
  return { n: v.n, good: pos, bad: v.sk || 0 };
}
function autoTune() {
  if (meta.get('algo_auto') === 'off') return;
  const b = JSON.parse(meta.get('algo_b') || 'null'), since = Number(meta.get('algo_b_since') || 0);
  if (b && since) {
    const age = now() - since, A = groupStats(0, since), B = groupStats(1, since);
    if (age < 5 * DAY) return;
    if ((A.n < MIN_VIEWS || B.n < MIN_VIEWS) && age < 21 * DAY) return; // wait for more data
    const rate = (g) => (g.good - g.bad) / Math.max(1, g.n);
    const pa = A.good / Math.max(1, A.n), pb = B.good / Math.max(1, B.n), pp = (A.good + B.good) / Math.max(1, A.n + B.n);
    const z = (pb - pa) / Math.sqrt(Math.max(1e-9, pp * (1 - pp) * (1 / Math.max(1, A.n) + 1 / Math.max(1, B.n))));
    const win = A.n >= MIN_VIEWS && B.n >= MIN_VIEWS && z > 1.96 && rate(B) > rate(A) * 1.03;
    if (win) meta.set('algo_a', JSON.stringify({ ...JSON.parse(meta.get('algo_a') || '{}'), ...b }));
    meta.set('algo_b', 'null'); meta.set('algo_b_since', ''); rankCache.clear();
    const hist = JSON.parse(meta.get('algo_history') || '[]');
    hist.unshift({ at: now(), weights: b, result: win ? 'kept' : 'dropped', A: { n: A.n, good: A.good, bad: A.bad }, B: { n: B.n, good: B.good, bad: B.bad }, z: Math.round(z * 100) / 100 });
    meta.set('algo_history', JSON.stringify(hist.slice(0, 30)));
    team.log('analyst', win ? 'algorithm test won – now used for everyone' : 'algorithm test dropped', '', `${JSON.stringify(b)} · good/view A ${(pa * 100).toFixed(1)}% vs B ${(pb * 100).toFixed(1)}% · z=${z.toFixed(2)}`);
    return;
  }
  // Start the next experiment: change one weight by 20–35%, never one that was just tried and dropped.
  if (get('SELECT COUNT(DISTINCT user_id) n FROM views WHERE created_at > ?', now() - 7 * DAY).n < 20) return; // too few active people for a fair test
  const cur = { ...DEFAULT_W, ...JSON.parse(meta.get('algo_a') || '{}') };
  const hist = JSON.parse(meta.get('algo_history') || '[]').slice(0, 6);
  const keys = Object.keys(DEFAULT_W).filter((k) => !hist.slice(0, 2).some((h) => h.result === 'dropped' && Object.keys(h.weights)[0] === k));
  const k = keys[Math.floor(Math.random() * keys.length)] || 'interest';
  const [lo, hi] = ALGO_KEYS[k], f = (Math.random() < 0.5 ? -1 : 1) * (0.2 + Math.random() * 0.15);
  const val = Math.round(Math.max(lo, Math.min(hi, cur[k] * (1 + f))) * 100) / 100;
  meta.set('algo_b', JSON.stringify({ [k]: val })); meta.set('algo_b_since', now()); rankCache.clear();
  team.log('analyst', 'started an algorithm test', '', `${k}: ${cur[k]} → ${val} for half of the users`);
}
admin.get('/algo', ownerOnly, (req, res) => res.json(algoMetrics(Math.max(3, Math.min(60, Number(req.query.days) || 14)))));
admin.post('/algo', ownerOnly, (req, res) => {
  const act = req.body?.action;
  if (act === 'test') { meta.set('algo_b', JSON.stringify(cleanWeights(req.body.weights))); meta.set('algo_b_since', now()); }
  else if (act === 'stop') { meta.set('algo_b', 'null'); meta.set('algo_b_since', ''); }
  else if (act === 'auto') meta.set('algo_auto', req.body.on ? 'on' : 'off');
  else if (act === 'tune') autoTune();
  else if (act === 'promote') { const b = JSON.parse(meta.get('algo_b') || 'null'); if (b) { meta.set('algo_a', JSON.stringify({ ...JSON.parse(meta.get('algo_a') || '{}'), ...b })); meta.set('algo_b', 'null'); meta.set('algo_b_since', ''); } }
  else return fail(res, 400, 'bad_request');
  rankCache.clear(); modLog(req.user, 'algorithm: ' + act, null, JSON.stringify(req.body.weights || ''));
  res.json(algoMetrics(14));
});
// ---------- Content index: an AI reads every post and files it ----------
// For each photo/spin the AI looks at the picture (or video cover) and caption and stores: one category,
// a few specific topics ("piano", "classical music"), a short description and whether it suits young people.
// The algorithm learns which TOPICS someone likes, so a piano video reaches piano lovers – not only fans of the maker.
// Only the post itself is read; nothing about the viewer goes to the AI.
const CAT_KEYS = Object.keys(algo.CATEGORIES);
async function classifyPost(p) {
  if (!ENV.AI || ENV.AI_TEAM === 'off' || !p) return null;
  const name = p.thumb || (p.is_video ? null : p.media);
  let img = null;
  if (name) { try { const r = await media.serve(ENV, name, new Request('https://m/')); if (r.ok) { const b = new Uint8Array(await r.arrayBuffer()); if (b.length < 1.5e6) img = b; } } catch {} }
  const prompt = `You file posts for the recommendation system of the social app Kring. Look at the ${p.is_video ? 'video cover' : 'photo'}${img ? '' : ' (not available)'} and the caption.
Caption: «${String(p.caption || '').slice(0, 600)}»${p.credit ? `\nSource: ${p.credit}` : ''}
Answer ONLY JSON: {"category":"one of ${CAT_KEYS.join('|')}|other","topics":["3 to 6 lowercase English topics, most specific first, e.g. piano, classical music, music performance"],"description":"one short neutral English sentence about what is shown","youth_ok":true|false,"fun":1-10}
fun = how fun, surprising, beautiful or satisfying this is for teenagers scrolling short videos (10 = they would share it; 1 = dull: empty rooms, meetings, documents, static shots where nothing happens).
youth_ok=false for war, weapons, violence, accidents, gore, sexual content, drugs, political figures or news about conflicts. Never name or guess who a person is.`;
  try {
    const content = [{ type: 'text', text: prompt }, ...(img ? [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64of(img) } }] : [])];
    const out = await Promise.race([ENV.AI.run(ENV.VISION_MODEL || '@cf/mistralai/mistral-small-3.1-24b-instruct', { messages: [{ role: 'user', content }], max_tokens: 220, temperature: 0 }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 30000))]);
    const txt = out?.response ?? out; const j = typeof txt === 'object' ? txt : JSON.parse((String(txt).match(/\{[\s\S]*\}/) || ['{}'])[0]);
    const cat = CAT_KEYS.includes(j.category) ? j.category : null;
    const topics = [...new Set((Array.isArray(j.topics) ? j.topics : []).map((t) => String(t).toLowerCase().replace(/[^a-z0-9 &'-]/g, '').trim().slice(0, 40)).filter((t) => t.length > 1))].slice(0, 6);
    if (!topics.length && !cat) return null;
    const fun = Math.max(1, Math.min(10, Math.round(Number(j.fun) || 0))) || null;
    const row = { category: cat, topics, description: String(j.description || '').slice(0, 200), youth_ok: j.youth_ok === false ? 0 : 1, fun };
    run('INSERT OR REPLACE INTO content_index (post_id, category, topics, description, youth_ok, fun, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', p.id, row.category, JSON.stringify(topics), row.description, row.youth_ok, fun, 'vision', now());
    return row;
  } catch { return null; }
}
// Every hour: file posts that are not in the index yet (newest first).
async function indexContent(max = 40) {
  // New posts first; then the AI accounts' videos that were filed before the fun score existed.
  const rows = all(`SELECT p.* FROM posts p LEFT JOIN content_index c ON c.post_id = p.id WHERE (c.post_id IS NULL OR (c.fun IS NULL AND p.id IN (SELECT post_id FROM curated WHERE post_id IS NOT NULL))) AND p.status = 'ready' AND p.kind IN ('photo','reel') ORDER BY c.post_id IS NOT NULL, p.id DESC LIMIT ?`, max);
  let n = 0;
  for (const p of rows) {
    const ci = await classifyPost(p); if (!ci) continue; n++;
    // Videos the AI accounts picked that turn out not to be fun for young people are taken down.
    if ((!ci.youth_ok || (ci.fun && ci.fun < 5)) && get("SELECT 1 x FROM curated WHERE post_id = ? AND source LIKE 'commons:%'", p.id)) { run('DELETE FROM posts WHERE id = ?', p.id); media.remove(ENV, ...[p.media, p.thumb, p.media_alt].filter(Boolean)); team.log('curator', 'took down an unsuitable AI video', '#' + p.id, ci.description); }
  }
  return n;
}
admin.get('/content-index', ownerOnly, (req, res) => { // eslint-disable-line
  const total = get("SELECT COUNT(*) n FROM posts WHERE status = 'ready' AND kind IN ('photo','reel')").n, done = get('SELECT COUNT(*) n FROM content_index').n;
  res.json({ total, done, cats: all('SELECT category c, COUNT(*) n FROM content_index GROUP BY category ORDER BY n DESC'), recent: all('SELECT c.* FROM content_index c ORDER BY c.created_at DESC LIMIT 30').map((r) => ({ postId: r.post_id, category: r.category, topics: JSON.parse(r.topics), description: r.description, youthOk: !!r.youth_ok })) });
});
admin.post('/content-index/run', ownerOnly, async (req, res) => res.json({ ok: true, filed: await indexContent(Math.min(60, Number(req.body?.count) || 20)) }));
// ---------- AI Editor: "Featured today" + challenge of the week ----------
// Every morning the editor picks the best posts from real people (not AI accounts) of the last two days:
// liked, saved and watched a lot for their size, fun according to the content index, suitable for everyone, never political.
// Small creators get a fair chance (engagement is measured per view, and one post per person).
async function editorPick(force = false) {
  const day = new Date().toISOString().slice(0, 10);
  if (!force && meta.get('featured_day') === day) return { day, skipped: true };
  meta.set('featured_day', day);
  const since = now() - 2 * DAY;
  const rows = all(`SELECT p.*, c.fun, c.youth_ok, c.description,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) lk, (SELECT COUNT(*) FROM saves WHERE post_id = p.id) sv,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id AND status = 'visible') cm, (SELECT COUNT(*) FROM views WHERE post_id = p.id) vw,
      (SELECT COALESCE(SUM(completed), 0) FROM views WHERE post_id = p.id) dn
    FROM posts p JOIN users u ON u.id = p.user_id LEFT JOIN content_index c ON c.post_id = p.id
    WHERE p.created_at > ? AND p.status = 'ready' AND p.audience = 'public' AND p.kind IN ('photo','reel') AND p.album_id IS NULL AND COALESCE(p.political, 0) = 0
      AND u.is_ai = 0 AND u.private = 0 AND COALESCE(u.account_label, '') != 'political' AND (u.banned_until IS NULL OR u.banned_until < ?) AND COALESCE(c.youth_ok, 1) = 1
    LIMIT 2000`, since, now());
  const scored = rows.map((p) => { const eng = p.lk * 3 + p.sv * 5 + p.cm * 2 + p.dn; const perView = eng / Math.max(8, p.vw);
    return { p, score: (perView * 4 + Math.log10(1 + eng)) * (p.fun ? 0.6 + p.fun * 0.08 : 0.9) }; })
    .filter((x) => x.p.lk + x.p.sv + x.p.cm >= 1).sort((a, b) => b.score - a.score);
  const seen = new Set(), picks = [];
  for (const x of scored) { if (seen.has(x.p.user_id)) continue; seen.add(x.p.user_id); picks.push(x); if (picks.length >= 8) break; }
  run('DELETE FROM featured WHERE day = ?', day);
  let rank = 0;
  for (const { p } of picks) {
    let why = null;
    if (ENV.AI && ENV.AI_TEAM !== 'off') try {
      why = await team.llm('You are the friendly editor of the social app Kring. Write why this post is featured today. Answer ONLY JSON {"nl":"max 8 words, Dutch","en":"max 8 words, English"}. Positive, no names of people, no emojis spam (max 1).',
        `Post: ${p.description || ''}\nCaption: ${String(p.caption || '').slice(0, 300)}`, true, 15000);
    } catch {}
    run('INSERT INTO featured (post_id, day, rank, reason, created_at) VALUES (?, ?, ?, ?, ?)', p.id, day, rank++, why?.nl ? JSON.stringify({ nl: String(why.nl).slice(0, 80), en: String(why.en || why.nl).slice(0, 80) }) : null, now());
    notify(p.user_id, get("SELECT id FROM users WHERE username = 'kring'")?.id || null, 'featured', p.id);
  }
  // @kring reposts the top 3 (credit stays with the maker).
  const k = get("SELECT id FROM users WHERE username = 'kring'");
  if (k) for (const { p } of picks.slice(0, 3)) run('INSERT OR IGNORE INTO reposts (user_id, post_id, created_at) VALUES (?, ?, ?)', k.id, p.id, now());
  if (picks.length) team.log('editor', `featured ${picks.length} posts`, day, picks.map((x) => '#' + x.p.id).join(' '));
  // Monday: pick the challenge of the week from what is rising (hashtags used by several real people), else the next one from the list.
  const dow = new Date().getUTCDay();
  if (force || dow === 1 || !meta.get('week_challenge')) {
    const rising = get(`SELECT h.tag, COUNT(DISTINCT p.user_id) n FROM hashtags h JOIN posts p ON p.id = h.post_id JOIN users u ON u.id = p.user_id
      WHERE p.created_at > ? AND u.is_ai = 0 AND COALESCE(p.political, 0) = 0 AND h.tag NOT IN ('weetje','wistjedat','fyp','foryou','kring') GROUP BY h.tag HAVING n >= 3 ORDER BY n DESC LIMIT 1`, now() - 7 * DAY);
    const tag = rising?.tag || CHALLENGES[Math.floor(now() / (7 * DAY)) % CHALLENGES.length].tag;
    meta.set('week_challenge', JSON.stringify({ tag, since: now(), rising: !!rising }));
    team.log('editor', 'new challenge of the week', '#' + tag, rising ? `${rising.n} people used it this week` : 'from the list');
  }
  return { day, featured: picks.length };
}
app.get('/api/featured', auth, (req, res) => {
  let rows = all('SELECT f.reason, p.* FROM featured f JOIN posts p ON p.id = f.post_id WHERE f.day = ? ORDER BY f.rank', meta.get('featured_day') || '');
  rows = rows.filter((p) => canSee(req.user, p) && !isLocked(req.user, p) && !blockedEither(req.user.id, p.user_id));
  let wc = null; try { wc = JSON.parse(meta.get('week_challenge') || 'null'); } catch {}
  res.json({ posts: rows.map((p) => { let r = null; try { r = JSON.parse(p.reason || 'null'); } catch {} return { ...postOut(req.user, p), featuredReason: r ? r[req.user.lang === 'nl' ? 'nl' : 'en'] : null }; }), challenge: wc });
});
admin.post('/editor/run', ownerOnly, async (req, res) => res.json({ ok: true, ...(await editorPick(true)) }));
// ---------- daily challenge (same list as the app) ----------
const CHALLENGES = [{ tag: 'uitzicht' }, { tag: 'mijnhuisdier' }, { tag: 'eten' }, { tag: 'outfit' }, { tag: 'zonsondergang' }, { tag: 'mijnstad' }, { tag: 'throwback' },
  { tag: 'skills' }, { tag: 'mijnkamer' }, { tag: 'sport' }, { tag: 'muziek' }, { tag: 'natuur' }, { tag: 'vrienden' }, { tag: 'slowmo' }];
// ---------- @weetjes: an AI account that posts fun facts ----------
// The cards are made beforehand by tools/make_facts.py (public/facts/<n>.jpg); the Worker hands them over one by one.
async function ensureFacts() {
  let f = get("SELECT * FROM users WHERE username = 'weetjes'");
  if (!f) {
    const r = run(`INSERT INTO users (username, email, display_name, pass_hash, birthdate, role, lang, bio, is_ai, created_at)
      VALUES ('weetjes', 'weetjes@kring.invalid', 'Weetjes 🧠', ?, '2000-01-01', 'user', 'nl', ?, 1, ?)`,
      await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10), 'Elke dag nieuwe weetjes 🤯 Wist je dat…? Een AI-account van Kring. Fun facts every day.', now());
    f = get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid));
    team.log('helper', 'created the @weetjes facts account', '@weetjes', '');
  }
  return f;
}
// ---------- official @kring account ----------
// Kring's own account for news and updates. Nobody else can take this name (see names.js). It has no password:
// the owner opens it from Kring HQ ("Use the Kring account") and it then sits in their account switcher.
async function ensureOfficial() {
  let k = get("SELECT * FROM users WHERE username = 'kring'");
  if (!k) {
    const r = run(`INSERT INTO users (username, email, display_name, pass_hash, birthdate, role, lang, bio, verified, verified_label, account_label, created_at)
      VALUES ('kring', 'official@kring.invalid', 'Kring', ?, '2000-01-01', 'user', 'en', ?, 1, 'Official account', 'business', ?)`,
      await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10), 'The official Kring account 🇪🇺 News, updates and tips. A European social network – made in Europe, data in Europe.', now());
    k = get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid));
    team.log('helper', 'created the official @kring account', '@kring', '');
  }
  return k;
}
admin.post('/official/use', ownerOnly, async (req, res) => {
  const k = await ensureOfficial();
  if (!accountRoom(req, k.id)) return fail(res, 400, 'max_accounts');
  setSession(req, res, k.id); modLog(req.user, 'opened the official @kring account', '@kring');
  res.json({ ok: true });
});
// ---------- AI Bot Hunter ----------
// Scores accounts on signs of being a bot. Clear bots are blocked straight away (they can appeal to a human);
// accounts in doubt go to the queue in Kring HQ. Blocked bots that don't appeal within 30 days are deleted.
const BOT_BAN = 'Automatically blocked by AI Bot Hunter: this account behaves like a bot. Are you a real person? Appeal and a human will look at it.';
function botSignals(u) {
  const sig = []; let score = 0; const add = (w, why) => { score += w; sig.push(why); };
  const ageH = (now() - u.created_at) / 3600e3;
  const follows = get('SELECT COUNT(*) n FROM follows WHERE follower_id = ?', u.id).n;
  const fans = get("SELECT COUNT(*) n FROM follows WHERE followee_id = ? AND status = 'accepted'", u.id).n;
  const posts = get('SELECT COUNT(*) n FROM posts WHERE user_id = ?', u.id).n;
  const firstHourFollows = get('SELECT COUNT(*) n FROM follows WHERE follower_id = ? AND created_at < ?', u.id, u.created_at + 3600e3).n;
  const dupComments = get('SELECT MAX(c) m FROM (SELECT COUNT(*) c FROM comments WHERE user_id = ? AND created_at > ? GROUP BY lower(text))', u.id, now() - 7 * DAY)?.m || 0;
  const linkComments = get("SELECT COUNT(*) n FROM comments WHERE user_id = ? AND created_at > ? AND (text LIKE '%http%' OR text LIKE '%www.%' OR text LIKE '%.com%')", u.id, now() - 7 * DAY).n;
  const massDm = get('SELECT MAX(c) m FROM (SELECT COUNT(DISTINCT to_id) c FROM messages WHERE from_id = ? AND created_at > ? GROUP BY lower(text))', u.id, now() - 7 * DAY)?.m || 0;
  const twins = get('SELECT COUNT(*) n FROM users WHERE id != ? AND is_ai = 0 AND ABS(created_at - ?) < 600000 AND substr(username, 1, 5) = substr(?, 1, 5)', u.id, u.created_at, u.username).n;
  if (!u.avatar) add(0.1, 'no profile photo');
  if (!u.bio) add(0.05, 'empty bio');
  if (/\d{4,}$/.test(u.username) || /^[a-z]{2,4}\d{3,}[a-z]*$/.test(u.username) || /[bcdfghjklmnpqrstvwxz]{5,}/.test(u.username)) add(0.15, 'random-looking username');
  if (firstHourFollows > 40) add(0.25, `${firstHourFollows} follows in its first hour`);
  if (follows > 100 && follows > 20 * Math.max(1, fans)) add(0.2, `follows ${follows}, followed by ${fans}`);
  if (posts === 0 && follows > 30 && ageH > 2) add(0.15, 'no posts but many follows');
  if (dupComments >= 3) add(0.3, `same comment ${dupComments}× this week`);
  if (linkComments >= 3) add(0.15, `${linkComments} comments with links`);
  if (massDm >= 5) add(0.35, `same message to ${massDm} people`);
  if (twins >= 3) add(0.2, `${twins} look-alike accounts made at the same time`);
  const sameIp = u.signup_ip ? get('SELECT COUNT(*) n FROM users WHERE id != ? AND is_ai = 0 AND signup_ip = ? AND ABS(created_at - ?) < ?', u.id, u.signup_ip, u.created_at, DAY).n : 0;
  if (sameIp >= 3) add(0.25, `${sameIp} other accounts made from the same internet connection that day`);
  return { score: Math.min(1, Math.round(score * 100) / 100), signals: sig };
}
async function huntBots({ all: everyone = false } = {}) {
  const since = everyone ? 0 : now() - 2 * DAY;
  const users = all(`SELECT * FROM users WHERE is_ai = 0 AND role = 'user' AND verified = 0 AND (banned_until IS NULL OR banned_until < ?) AND (last_seen > ? OR created_at > ?) LIMIT 2000`, now(), since, since);
  let blocked = 0, queued = 0;
  for (const u of users) {
    const { score, signals } = botSignals(u);
    run('UPDATE users SET bot_score = ? WHERE id = ?', score, u.id);
    if (score < 0.45) continue;
    let verdict = score >= 0.7 ? 'bot' : 'unsure';
    if (verdict === 'bot') {
      // Second opinion from the AI team before a block; offline AI = a human decides.
      const r = await team.llm('You are AI Bot Hunter on the social app Kring. Decide whether an account is an automated bot/spam account or a real (maybe just new or shy) person. Be careful: blocking a real person is worse than missing a bot. Answer ONLY JSON {"bot":true|false,"confidence":0..1,"reason":"short English sentence"}',
        `Username: @${u.username}\nDisplay name: ${u.display_name}\nBio: ${u.bio || '(empty)'}\nAccount age: ${Math.round((now() - u.created_at) / 3600e3)} hours\nSignals: ${signals.join('; ')}\nRecent comments: ${all('SELECT text FROM comments WHERE user_id = ? ORDER BY id DESC LIMIT 5', u.id).map((c) => c.text.slice(0, 80)).join(' | ') || '(none)'}`, true, 15000).catch(() => null);
      if (!(r && r.bot === true && Number(r.confidence) >= 0.8)) verdict = 'unsure';
      else {
        run('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?', PERMANENT, BOT_BAN, u.id);
        run('DELETE FROM sessions WHERE user_id = ?', u.id);
        team.log('bothunter', 'blocked a bot', '@' + u.username, `${Math.round(score * 100)}% – ${signals.join('; ')} – ${String(r.reason || '').slice(0, 120)}`);
        blocked++; continue;
      }
    }
    if (!get("SELECT 1 x FROM reports WHERE target_type = 'user' AND target_id = ? AND reason = 'spam' AND status = 'open'", u.id)) {
      run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('user', ?, ?, 'ai', 'spam', ?, ?, 'open', ?)`,
        u.id, u.id, 'AI Bot Hunter: might be a bot', `Bot score ${Math.round(score * 100)}%: ${signals.join('; ')} | Judge: needs a human – possible bot`, now());
      queued++;
    }
  }
  // Bots that didn't appeal within 30 days are removed for good.
  for (const u of all("SELECT * FROM users WHERE ban_reason = ? AND banned_until = ? AND id NOT IN (SELECT user_id FROM appeals WHERE status = 'open') AND last_seen < ?", BOT_BAN, PERMANENT, now() - 30 * DAY)) {
    team.log('bothunter', 'deleted blocked bot (no appeal in 30 days)', '@' + u.username, ''); deleteUser(u.id);
  }
  if (blocked || queued) team.log('bothunter', 'scan finished', '', `${blocked} blocked, ${queued} sent to the queue`);
  return { checked: users.length, blocked, queued };
}
admin.post('/hunt-bots', ownerOnly, async (req, res) => res.json(await huntBots({ all: true })));
// ---------- name scan ----------
const NAME_LABEL = { name_owner: 'looks like the owner', name_staff: 'looks like Kring staff / official', name_verified: 'looks like a verified account', name_famous: 'looks like a famous person or brand', name_fake_badge: 'fake badge in name' };
async function scanNames() {
  const prot = all("SELECT id, username, display_name, role FROM users WHERE (role != 'user' OR verified = 1) AND is_ai = 0 LIMIT 1000").map((p) => ({ id: p.id, owner: p.role === 'owner', names: [p.username, p.display_name] }));
  let found = 0;
  for (const u of all("SELECT * FROM users WHERE role = 'user' AND verified = 0 AND is_ai = 0 AND (banned_until IS NULL OR banned_until < ?)", now())) {
    const np = await nameProblem({ username: u.username, displayName: u.display_name, bio: u.bio, selfId: u.id, protectedNames: prot });
    if (!np || get("SELECT 1 x FROM reports WHERE target_type = 'user' AND target_id = ? AND reason = 'impersonation' AND created_at > ?", u.id, now() - 30 * DAY)) continue;
    run(`INSERT INTO reports (target_type, target_id, author_id, source, reason, details, ai_score, status, created_at) VALUES ('user', ?, ?, 'ai', 'impersonation', ?, ?, 'open', ?)`,
      u.id, u.id, 'Automatic name check: @' + u.username + ' / ' + u.display_name, 'Name check: ' + NAME_LABEL[np] + ' | Judge: needs a human – automatic name scan', now());
    found++;
  }
  if (found) team.log('shield', 'name scan', '', `${found} account(s) sent to the queue`);
  return found;
}
admin.post('/scan-names', ownerOnly, async (req, res) => res.json({ found: await scanNames() }));
// ---------- back-ups ----------
// Every night a copy of the whole database (not the photos and videos) is made, compressed and encrypted (AES-256-GCM)
// and kept for 7 days in the EU media store. The owner can download one: that file is encrypted again with the
// data-vault password, so it is useless to anyone without that password. With the file and the password Kring can be restored.
const SKIP_TABLES = new Set(['sessions', 'reset_tokens', 'temp_kv', 'stats_views', 'push_subs', 'backups', '_cf_KV', 'sqlite_sequence']);
const backupTables = () => all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").map((r) => r.name).filter((n) => !SKIP_TABLES.has(n));
async function gzip(bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); }
async function gunzip(bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
async function backupKey() { let hex = meta.get('backup_key'); if (!hex) { hex = media.randomKeyHex(); meta.set('backup_key', hex); } return media.sealKey(hex); }
async function makeBackup() {
  const data = { kring: 1, at: now(), tables: {} }; let rows = 0;
  for (const tname of backupTables()) { const r = all(`SELECT * FROM "${tname}"`); data.tables[tname] = r; rows += r.length; }
  const packed = await gzip(new TextEncoder().encode(JSON.stringify(data)));
  const name = await media.encryptStore(ENV, await backupKey(), packed, 'application/gzip');
  run('INSERT INTO backups (name, bytes, rows, created_at) VALUES (?, ?, ?, ?)', name, packed.length, rows, now());
  for (const old of all('SELECT * FROM backups ORDER BY id DESC LIMIT -1 OFFSET 7')) { removeFiles(old.name); run('DELETE FROM backups WHERE id = ?', old.id); }
  team.log('analyst', 'made a back-up', '', `${rows} rows, ${Math.round(packed.length / 1024)} KB`);
  return { rows, bytes: packed.length };
}
// Password-based key for downloaded files (PBKDF2, 200 000 rounds).
async function pwKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 200000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function checkVaultPw(req, res) {
  const k = 'vaultfail:' + req.user.id, t = now(), fails = (buckets.get(k) || []).filter((x) => t - x < 30 * 60e3);
  if (fails.length >= 5) { fail(res, 429, 'too_many'); return null; }
  const pw = String(req.body?.password || ''), h = meta.get('vault_hash');
  if (!h || !(await bcrypt.compare(pw, h))) { fails.push(t); buckets.set(k, fails); modLog(req.user, 'wrong data vault password (back-up)', null); fail(res, 401, 'wrong_password'); return null; }
  return pw;
}
admin.get('/backups', ownerOnly, (req, res) => res.json({ backups: all('SELECT id, bytes, rows, created_at createdAt FROM backups ORDER BY id DESC'), vaultSet: !!meta.get('vault_hash') }));
admin.post('/backups', ownerOnly, async (req, res) => { if (limited('backup:' + req.user.id, 3, 3600e3)) return fail(res, 429, 'too_many'); const r = await makeBackup(); modLog(req.user, 'made a back-up', null); res.json({ ok: true, ...r }); });
admin.post('/backups/:id/download', ownerOnly, async (req, res) => {
  const pw = await checkVaultPw(req, res); if (pw === null) return;
  const b = get('SELECT * FROM backups WHERE id = ?', Number(req.params.id)); if (!b) return fail(res, 404, 'not_found');
  const f = await media.loadDecrypted(ENV, await backupKey(), b.name); if (!f) return fail(res, 404, 'not_found');
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await pwKey(pw, salt), f.bytes));
  const magic = new TextEncoder().encode('KRINGBK1'), out = new Uint8Array(8 + 16 + 12 + ct.length);
  out.set(magic, 0); out.set(salt, 8); out.set(iv, 24); out.set(ct, 36);
  modLog(req.user, 'downloaded a back-up', null);
  const day = new Date(b.created_at).toISOString().slice(0, 10);
  res.stream(new Response(out, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="kring-backup-${day}.kringbackup"`, 'Cache-Control': 'no-store' } }));
});
// Restore from a downloaded file. Replaces the data (photos stay as they are). A fresh back-up of the current state is made first.
admin.post('/backups/restore', ownerOnly, upload({ maxMb: 100, accept: /.*/ }), async (req, res) => {
  if (String(req.body?.confirm || '') !== 'HERSTEL' && String(req.body?.confirm || '') !== 'RESTORE') return fail(res, 400, 'confirm_needed');
  const pw = await checkVaultPw(req, res); if (pw === null) return;
  const f = req.files?.file?.[0]; if (!f) return fail(res, 400, 'bad_request');
  const all8 = new Uint8Array(await f.arrayBuffer());
  if (new TextDecoder().decode(all8.slice(0, 8)) !== 'KRINGBK1') return fail(res, 400, 'bad_backup');
  let data;
  try { const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all8.slice(24, 36) }, await pwKey(pw, all8.slice(8, 24)), all8.slice(36)); data = JSON.parse(new TextDecoder().decode(await gunzip(new Uint8Array(plain)))); }
  catch { return fail(res, 400, 'bad_backup'); }
  if (data?.kring !== 1 || !data.tables?.users?.length) return fail(res, 400, 'bad_backup');
  await makeBackup();
  const have = new Set(backupTables()); let rows = 0;
  // Deleting users would also delete (cascade) their logins, so keep those aside and put them back afterwards.
  const keep = { sessions: all('SELECT * FROM sessions'), push_subs: all('SELECT * FROM push_subs') };
  const ins = (tname, r, cols) => { const ks = Object.keys(r).filter((k) => cols.has(k)); if (!ks.length) return 0;
    run(`INSERT OR IGNORE INTO "${tname}" (${ks.map((k) => `"${k}"`).join(',')}) VALUES (${ks.map(() => '?').join(',')})`, ...ks.map((k) => r[k])); return 1; };
  tx(() => {
    run('PRAGMA defer_foreign_keys = ON'); // check links between tables only at the end
    const names = Object.keys(data.tables).filter((n) => have.has(n));
    for (const tname of names) run(`DELETE FROM "${tname}"`);
    for (const tname of names) { const cols = new Set(all(`PRAGMA table_info("${tname}")`).map((c) => c.name)); for (const r of data.tables[tname]) rows += ins(tname, r, cols); }
    for (const [tname, list] of Object.entries(keep)) { const cols = new Set(all(`PRAGMA table_info("${tname}")`).map((c) => c.name)); for (const r of list) if (get('SELECT 1 x FROM users WHERE id = ?', r.user_id)) ins(tname, r, cols); }
  });
  rankCache.clear?.();
  modLog(req.user, 'restored a back-up', null, `${rows} rows from ${new Date(data.at).toISOString()}`);
  res.json({ ok: true, rows, from: data.at });
});
app.use('/api/admin', admin);
app.use('/api', (req, res) => fail(res, 404, 'not_found'));

// Cloudflare cron + alarm: daily report, clean-up, AI Judge catch-up, seeding.
async function maintenance() {
  run('DELETE FROM sessions WHERE expires_at < ?', now());
  run('DELETE FROM reset_tokens WHERE expires_at < ?', now());
  run('DELETE FROM stats_views WHERE created_at < ?', now() - 395 * DAY);
  temp.clean();
  for (const v of all("SELECT id, video, doc, doc_blur FROM verify_requests WHERE (video IS NOT NULL OR doc IS NOT NULL OR doc_blur IS NOT NULL) AND created_at < ?", now() - 30 * DAY)) { removeFiles(v.video, v.doc, v.doc_blur); run('UPDATE verify_requests SET video = NULL, doc = NULL, doc_blur = NULL WHERE id = ?', v.id); }
  run("UPDATE users SET verified = 1, verified_label = COALESCE(verified_label, 'Founder') WHERE role = 'owner'");
  run("UPDATE posts SET status = 'failed' WHERE status = 'processing' AND created_at < ?", now() - 10 * 60e3);
  for (const r of all("SELECT id FROM reports WHERE status = 'open' AND (ai_score IS NULL OR ai_score NOT LIKE '%Judge:%') LIMIT 20")) queueReport(r.id);
  await judgeChain;
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(new Date()));
  if (hour >= 8) await team.dailyReport().catch(() => {});
  // 8:00: the AI Editor picks today's featured posts.
  if (hour >= 8) await editorPick().catch((e) => team.log('editor', 'editor failed', '', String(e).slice(0, 120)));
  // 18:00: once a week, invite people who haven't posted for a week to join today's challenge.
  if (hour === 18 && now() - Number(meta.get('challenge_sent') || 0) > 20 * 3600e3) {
    meta.set('challenge_sent', now());
    const k = get("SELECT id FROM users WHERE username = 'kring'");
    const quiet = all(`SELECT u.id FROM users u WHERE u.is_ai = 0 AND u.last_seen > ? AND (u.banned_until IS NULL OR u.banned_until < ?)
      AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.user_id = u.id AND p.created_at > ?)
      AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.type = 'challenge' AND n.created_at > ?) LIMIT 3000`, now() - 30 * DAY, now(), now() - 7 * DAY, now() - 6.5 * DAY);
    let c = CHALLENGES[Math.floor(now() / DAY) % CHALLENGES.length]; try { const w = JSON.parse(meta.get('week_challenge') || 'null'); if (w?.tag) c = { tag: w.tag }; } catch {}
    for (const u of quiet) notify(u.id, k?.id || null, 'challenge', null, c.tag);
  }
  // 19:00: warn about streaks (3+ days) that end tonight.
  if (hour === 19 && now() - Number(meta.get('streak_warned') || 0) > 20 * 3600e3) {
    meta.set('streak_warned', now());
    const pairs = all('SELECT DISTINCT MIN(from_id, to_id) a, MAX(from_id, to_id) b FROM messages WHERE created_at > ?', now() - 2 * DAY);
    for (const { a, b } of pairs.slice(0, 2000)) { const st = streakOf(a, b); if (st.days >= 3 && st.atRisk) { if (!st.todayMe) notify(a, b, 'streak_risk', null, String(st.days)); if (!st.todayThem) notify(b, a, 'streak_risk', null, String(st.days)); } }
  }
  // Daily: tune the algorithm on real behaviour (A/B tests run by AI Analyst).
  if (hour === 5 && now() - Number(meta.get('algo_tuned') || 0) > 20 * 3600e3) { meta.set('algo_tuned', now()); try { autoTune(); } catch (e) { team.log('analyst', 'auto-tune failed', '', String(e).slice(0, 120)); } }
  // Daily: look for existing accounts whose name pretends to be the owner, staff, a verified account or someone famous.
  if (hour === 4 && now() - Number(meta.get('name_scan') || 0) > 20 * 3600e3) { meta.set('name_scan', now()); await scanNames().catch(() => {}); }
  // Older posts with music from Spotify, SoundCloud or YouTube: find a preview so the music plays by itself.
  for (const p of all("SELECT id, music FROM posts WHERE music IS NOT NULL AND music NOT LIKE '%\"preview\"%' AND music NOT LIKE '%\"type\":\"sound\"%' AND music NOT LIKE '%\"type\":\"deezer\"%' ORDER BY id DESC LIMIT 25")) {
    try { const m = await withPreview(JSON.parse(p.music)); if (m.preview) run('UPDATE posts SET music = ? WHERE id = ?', JSON.stringify(m), p.id); } catch {}
  }
  for (const u of all("SELECT id, song FROM users WHERE song IS NOT NULL AND song NOT LIKE '%\"preview\"%' AND song NOT LIKE '%\"type\":\"sound\"%' AND song NOT LIKE '%\"type\":\"deezer\"%' LIMIT 25")) {
    try { const m = await withPreview(JSON.parse(u.song)); if (m.preview) run('UPDATE users SET song = ? WHERE id = ?', JSON.stringify(m), u.id); } catch {}
  }
  run('DELETE FROM interactions WHERE created_at < ?', now() - 90 * DAY);
  // IP addresses: forget them after 90 days.
  run('UPDATE users SET signup_ip = NULL WHERE signup_ip IS NOT NULL AND created_at < ?', now() - 90 * DAY);
  run('UPDATE users SET last_ip = NULL, last_ip_at = NULL WHERE last_ip IS NOT NULL AND last_ip_at < ?', now() - 90 * DAY);
  run('UPDATE sessions SET ip = NULL WHERE ip IS NOT NULL AND created_at < ?', now() - 90 * DAY);
  // Countdown stickers: tell everyone who asked for a reminder.
  for (const r of all('SELECT * FROM countdown_reminders WHERE at <= ? LIMIT 500', now())) { notify(r.user_id, r.owner_id, 'countdown', null, r.title); run('DELETE FROM countdown_reminders WHERE post_id = ? AND user_id = ?', r.post_id, r.user_id); }
  // Algorithm reports: every report is rebuilt once a day (active people only, a few hundred per hour).
  for (const r of all("SELECT u.id FROM users u LEFT JOIN algo_reports a ON a.user_id = u.id WHERE u.is_ai = 0 AND u.last_seen > ? AND (a.created_at IS NULL OR a.created_at < ?) LIMIT 300", now() - 30 * DAY, now() - DAY)) { try { buildReport(r.id); } catch {} }
  await indexContent(40).catch((e) => team.log('curator', 'content index failed', '', String(e).slice(0, 120)));
  await huntBots().catch((e) => team.log('bothunter', 'scan failed', '', String(e).slice(0, 120)));
  // AI accounts post real spins every hour between 7:00 and 23:00 (3 per hour, max 48 a day).
  if (hour >= 7 && hour <= 23 && ENV.CURATOR !== 'off' && now() - Number(meta.get('curate_last') || 0) > 50 * 60e3
      && get("SELECT COUNT(*) n FROM curated WHERE post_id IS NOT NULL AND source LIKE 'commons:%' AND created_at > ?", now() - DAY).n < 48) {
    meta.set('curate_last', now());
    for (let i = 0; i < 3; i++) await curateSpin().catch((e) => team.log('curator', 'curator failed', '', String(e).slice(0, 120)));
  }
  // Nightly back-up (around 3–4 in the morning, or when the last one is over a day old).
  const last = get('SELECT created_at FROM backups ORDER BY id DESC LIMIT 1')?.created_at || 0;
  if ((hour === 3 && now() - last > 20 * 3600e3) || now() - last > 26 * 3600e3) await makeBackup().catch((e) => team.log('analyst', 'back-up failed', '', String(e).slice(0, 120)));
}

export class Kring extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ENV = env;
    guard.setEnv(env); team.setEnv(env);
    bindDb(ctx);
    OWNER_EMAIL = String(env.OWNER_EMAIL || '').toLowerCase();
    CONTACT_EMAIL = env.CONTACT_EMAIL || '';
    APP_URL = (env.APP_URL || '').replace(/\/$/, '');
    SPOTIFY_ID = env.SPOTIFY_CLIENT_ID || ''; SPOTIFY_SECRET = env.SPOTIFY_CLIENT_SECRET || '';
    SECRET = meta.get('secret');
    if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); meta.set('secret', SECRET); }
    // One-time: tell every mod that two-step verification is now required.
    if (!meta.get('mod2fa_notified')) { try { notifyMods2fa(); meta.set('mod2fa_notified', String(Date.now())); } catch {} }
    ctx.blockConcurrencyWhile(async () => { if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 60e3); });
  }
  async fetch(request) {
    const res = await app.handle(request);
    // The AI test users arrive once the owner has signed up.
    if (!meta.get('seeded-ai-v2') && get("SELECT 1 x FROM users WHERE role = 'owner'")) {
      seedAiUsers((m) => team.log('analyst', 'seeded', 'AI test users', m)).catch((e) => console.error('seed failed', e));
    }
    return res;
  }
  async alarm() {
    try { await maintenance(); } finally { await this.ctx.storage.setAlarm(Date.now() + 3600e3); }
  }
  // ---------- update announcements by @kring ----------
  // The Worker hands over the picture and spin made by tools/make_update.py; each update is posted once.
  async officialAvatar(jpg) {
    const k = await ensureOfficial(); if (k.avatar) return 'has';
    run('UPDATE users SET avatar = ? WHERE id = ?', await media.store(ENV, cleanJpeg(jpg).bytes, 'jpg'), k.id); return 'set';
  }
  // @weetjes: which fact should be posted now? A start burst of 8, then one every 2 hours between 8:00 and 22:00.
  async factDue(total) {
    const f = await ensureFacts(); const n = Number(meta.get('fact_next') || 0);
    if (n >= total) return { index: -1 };
    if (n === 0) return { index: 0, burst: 8, needAvatar: !f.avatar };
    const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' }).format(new Date()));
    if (hour < 8 || hour > 22 || now() - Number(meta.get('fact_last') || 0) < 115 * 60e3) return { index: -1, needAvatar: !f.avatar };
    return { index: n, burst: 1, needAvatar: !f.avatar };
  }
  async factsAvatar(jpg) { const f = await ensureFacts(); if (!f.avatar) run('UPDATE users SET avatar = ? WHERE id = ?', await media.store(ENV, cleanJpeg(jpg).bytes, 'jpg'), f.id); return 'ok'; }
  async postFact(i, fa, jpg, ageMs = 0) {
    if (get('SELECT 1 x FROM curated WHERE source = ?', 'fact:' + i)) { meta.set('fact_next', Math.max(Number(meta.get('fact_next') || 0), i + 1)); return 'already'; }
    run('INSERT OR IGNORE INTO curated (source, created_at) VALUES (?, ?)', 'fact:' + i, now());
    const f = await ensureFacts(), img = cleanJpeg(jpg), name = await media.store(ENV, img.bytes, 'jpg');
    const caption = `${fa.e} ${fa.nl}\n\n🇬🇧 ${fa.en}\n\nWist jij dit al? 👇 #weetje #wistjedat #${fa.t}`;
    const id = Number(run(`INSERT INTO posts (user_id, kind, caption, media, width, height, is_video, audience, status, ai_generated, created_at) VALUES (?, 'photo', ?, ?, 1080, 1350, 0, 'public', 'ready', 0, ?)`, f.id, caption, name, now() - ageMs).lastInsertRowid);
    run('UPDATE curated SET post_id = ? WHERE source = ?', id, 'fact:' + i);
    indexTags(id, caption);
    meta.set('fact_next', Math.max(Number(meta.get('fact_next') || 0), i + 1)); meta.set('fact_last', now());
    return 'posted';
  }
  async hasUpdate(id) { return !!get('SELECT 1 x FROM curated WHERE source = ?', 'update:' + id); }
  async postUpdate(u, jpg, mp4, thumb) {
    if (get('SELECT 1 x FROM curated WHERE source = ?', 'update:' + u.id)) return 'already';
    run('INSERT OR IGNORE INTO curated (source, created_at) VALUES (?, ?)', 'update:' + u.id, now());
    const k = await ensureOfficial();
    const list = (lang) => u.items.map((it) => `${it.emoji || '•'} ${it[lang]}`).join('\n');
    const caption = `${u.title.en} ✨\n\n${list('en')}\n\n🇳🇱 ${u.title.nl}:\n${list('nl')}\n\n#kringupdate #kring`;
    const img = cleanJpeg(jpg);
    const imgName = await media.store(ENV, img.bytes, 'jpg');
    run(`INSERT INTO posts (user_id, kind, caption, media, width, height, is_video, audience, status, created_at) VALUES (?, 'photo', ?, ?, ?, ?, 0, 'public', 'ready', ?)`, k.id, caption.slice(0, 2200), imgName, img.width || 1080, img.height || 1350, now());
    if (mp4 && thumb) {
      const vid = await media.store(ENV, new Uint8Array(stripMp4Meta(mp4)), 'mp4');
      const th = await media.store(ENV, cleanJpeg(thumb).bytes, 'jpg');
      run(`INSERT INTO posts (user_id, kind, caption, media, thumb, width, height, duration, is_video, audience, status, created_at) VALUES (?, 'reel', ?, ?, ?, 720, 1280, 15, 1, 'public', 'ready', ?)`, k.id, `${u.title.en} – ${u.date} ✨ #kringupdate`, vid, th, now() + 1);
    }
    team.log('helper', '@kring posted an update', '@kring', u.id);
    return 'posted';
  }
  // Called by the Worker before it streams a photo/video: may this visitor see it?
  async mediaAllowed(cookieHeader, name) {
    const t = cookie({ headers: { cookie: cookieHeader || '' } }, 'kring_sid');
    if (!t) return false;
    const s = get('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', sha(t));
    if (!s || s.expires_at < now()) return false;
    const user = get('SELECT * FROM users WHERE id = ?', s.user_id);
    return !!user && !isBanned(user) && mayLoadMedia(user, name);
  }
}
