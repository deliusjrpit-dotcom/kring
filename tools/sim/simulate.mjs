// Kring algorithm simulation – runs the REAL algorithm code (worker/algo.js) on a separate, local SQLite database.
// Nothing here touches the live app. Usage: node tools/sim/simulate.mjs [users] [days]
import { DatabaseSync } from 'node:sqlite';
import { bindDb, run, all, get } from '../../worker/db.js';
import * as algo from '../../worker/algo.js';

if (process.env.W) globalThis.__KRING_W = JSON.parse(process.env.W);
const USERS = Number(process.argv[2]) || 1000, DAYS = Number(process.argv[3]) || 7;
const POOL = Number(process.env.POOL) || 500; // how many recent posts the app ranks (same as the live app)
const H = 3600e3, DAY = 24 * H;
let rnd = 42; const rand = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rand() * a.length)];

// ---- a fake Durable Object storage on top of node:sqlite ----
const db = new DatabaseSync(':memory:');
const sqlApi = { exec(q, ...a) { const st = db.prepare(q); const isRead = /^\s*(select|pragma|with)/i.test(q);
  const rows = isRead ? st.all(...a) : (st.run(...a), []); return { toArray: () => rows, one: () => rows[0] }; } };
bindDb({ storage: { sql: sqlApi, transactionSync: (fn) => fn() } });

// ---- simulated world ----
const CATS = Object.keys(algo.CATEGORIES);
const COUNTRIES = ['nl', 'de', 'fr', 'es', 'it', 'pl', 'be', 'se', 'pt', 'at'];
let clock = Date.now() - DAYS * DAY;
const realNow = Date.now.bind(Date); Date.now = () => clock; // the algorithm sees the simulated time
const users = [];
for (let i = 1; i <= USERS; i++) {
  const likes = [pick(CATS), pick(CATS), ...(rand() < 0.5 ? [pick(CATS)] : [])];
  const u = { id: i, likes: new Set(likes), country: pick(COUNTRIES), creator: rand() < 0.2, picks: rand() < 0.4 ? [...new Set(likes)] : [] };
  users.push(u);
  run(`INSERT INTO users (id, username, email, display_name, pass_hash, birthdate, role, lang, country, picked_interests, created_at) VALUES (?, ?, ?, ?, 'x', '2004-01-01', 'user', 'nl', ?, ?, ?)`,
    i, 'u' + i, `u${i}@sim`, 'User ' + i, u.country, JSON.stringify(u.picks), clock);
}
const creators = users.filter((u) => u.creator);
// people mostly follow creators who share an interest
for (const u of users) {
  const n = 5 + Math.floor(rand() * 25);
  for (let k = 0; k < n; k++) {
    const c = rand() < 0.7 ? pick(creators.filter((x) => [...x.likes].some((l) => u.likes.has(l))) || creators) : pick(creators);
    if (c && c.id !== u.id) run("INSERT OR IGNORE INTO follows (follower_id, followee_id, status, created_at) VALUES (?, ?, 'accepted', ?)", u.id, c.id, clock);
  }
}
const posts = new Map(); let postId = 0;
function makePost(c, at) {
  const cat = rand() < 0.8 ? pick([...c.likes]) : pick(CATS);
  const words = algo.CATEGORIES[cat];
  // NOTAGS=1: most real people don't use hashtags. INDEX=1: the AI content index files every post (topics + category).
  const caption = process.env.NOTAGS ? pick(['Look at this', 'Today', 'Weekend vibes', 'New', 'Wow', '🔥', 'haha']) : `${pick(['Look at this', 'Today', 'Weekend vibes', 'New', 'Wow'])} #${pick(words)} #${pick(words)}`;
  const id = ++postId, quality = Math.min(1, Math.max(0, 0.5 + (rand() - 0.5) * 0.8)), reel = rand() < 0.5;
  run(`INSERT INTO posts (id, user_id, kind, caption, media, is_video, country, audience, status, created_at) VALUES (?, ?, ?, ?, 'x.jpg', ?, ?, 'public', 'ready', ?)`,
    id, c.id, reel ? 'reel' : 'photo', caption, reel ? 1 : 0, c.country, at);
  if (process.env.INDEX) run('INSERT INTO content_index (post_id, category, topics, youth_ok, created_at) VALUES (?, ?, ?, 1, ?)', id, cat, JSON.stringify([words[Math.floor(rand() * words.length)], words[0]]), at);
  posts.set(id, { id, cat, quality, reel, author: c.id });
}

// ---- how a simulated person reacts to a post ----
function react(u, p, at) {
  const match = u.likes.has(p.cat), follow = !!get("SELECT 1 x FROM follows WHERE follower_id = ? AND followee_id = ?", u.id, p.author);
  const appeal = (match ? 0.65 : 0.08) * (0.5 + p.quality) + (follow ? 0.1 : 0);
  const watched = p.reel ? (rand() < appeal ? 15000 + rand() * 30000 : 400 + rand() * 1500) : (rand() < appeal ? 4000 : 800);
  run(`INSERT INTO views (user_id, post_id, ms, completed, loops, skipped, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, post_id) DO NOTHING`,
    u.id, p.id, Math.round(watched), watched > 10000 ? 1 : 0, watched > 30000 ? 1 : 0, watched < 2000 ? 1 : 0, at);
  if (rand() < appeal * 0.7) run('INSERT OR IGNORE INTO likes (user_id, post_id, created_at) VALUES (?, ?, ?)', u.id, p.id, at);
  if (rand() < appeal * 0.15) run('INSERT OR IGNORE INTO saves (user_id, post_id, created_at) VALUES (?, ?, ?)', u.id, p.id, at);
  if (rand() < appeal * 0.1) run("INSERT INTO interactions (user_id, post_id, author_id, kind, created_at) VALUES (?, ?, ?, 'profile', ?)", u.id, p.id, p.author, at);
  return match;
}

// ---- run the days ----
const report = [];
const randomRel = () => { let s = 0; for (const u of users.slice(0, 200)) s += [...posts.values()].filter((p) => u.likes.has(p.cat)).length / posts.size; return s / 200; };
for (let day = 1; day <= DAYS; day++) {
  // creators post through the day
  for (const c of creators) { const n = Math.floor(rand() * 3); for (let k = 0; k < n; k++) makePost(c, clock + rand() * DAY); }
  clock += DAY;
  // a sample of people opens For you a few times
  const sample = users.filter(() => rand() < 0.35);
  let rel = 0, relPick = 0, nPick = 0, relNo = 0, nNo = 0, q = 0, shown = 0, t0 = performance.now(), calls = 0, authors = 0;
  for (const u of sample) {
    algo.forget(u.id);
    let rows = all(`SELECT * FROM posts WHERE user_id != ? AND created_at <= ? ORDER BY created_at DESC LIMIT ${POOL}`, u.id, clock);
    if (!process.env.NOEXTRA) rows = rows.concat(algo.extraCandidates(u.id, rows, clock - 14 * DAY).filter((p) => p.created_at <= clock));
    const ts = performance.now(); const feed = algo.rank(u.id, rows).slice(0, 20); calls++; t0 += 0; const dt = performance.now() - ts;
    let hits = 0; const seenAuthors = new Set();
    for (const r of feed) { const p = posts.get(r.id); if (react(u, p, clock - rand() * H)) hits++; q += p.quality; shown++; seenAuthors.add(p.author); }
    const share = feed.length ? hits / feed.length : 0; rel += share; authors += seenAuthors.size;
    if (u.picks.length) { relPick += share; nPick++; } else { relNo += share; nNo++; }
    u._ms = (u._ms || 0) + dt;
  }
  const ms = (performance.now() - t0) / Math.max(1, calls);
  report.push({ day, relevance: +(rel / sample.length * 100).toFixed(1), withPicks: +(relPick / Math.max(1, nPick) * 100).toFixed(1), withoutPicks: +(relNo / Math.max(1, nNo) * 100).toFixed(1),
    random: +(randomRel() * 100).toFixed(1), quality: +(q / shown).toFixed(2), creatorsPerFeed: +(authors / sample.length).toFixed(1), msPerFeed: +ms.toFixed(1), posts: posts.size });
  console.log(JSON.stringify(report.at(-1)));
}
console.log('SUMMARY ' + JSON.stringify({ users: USERS, creators: creators.length, posts: posts.size, likes: get('SELECT COUNT(*) n FROM likes').n, views: get('SELECT COUNT(*) n FROM views').n, pool: POOL }));
