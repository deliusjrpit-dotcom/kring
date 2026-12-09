// Kring recommendation algorithm.
// Signals (all from inside Kring, nothing from outside):
//  - closeness: how much you interact with someone (likes, comments, messages, follows, watch time)
//  - interests: countries and #hashtags of posts you liked, saved, commented on or watched to the end
//  - quality: likes, comments, saves and watch-through rate, relative to how many people saw it
//  - freshness: newer is better, with a slow decay
//  - variety: never too many posts from the same person in a row, and a bit of exploration
// Users can switch it off (Settings > Feed on time) and get a purely chronological feed.
import { get, all } from './db.js';

const HOUR = 3600e3;
const cache = new Map(); // userId -> { at, profile }

const tagsOf = (caption) => [...new Set((String(caption || '').toLowerCase().match(/#[\p{L}\p{N}_]{2,40}/gu) || []).map((t) => t.slice(1)))];

// Categories people can tick themselves. Each has words that are looked for in hashtags and captions (EN/NL/DE/FR/ES).
export const CATEGORIES = {
  music: ['music', 'muziek', 'musik', 'song', 'concert', 'festival', 'dj', 'rap', 'guitar', 'gitaar', 'piano'],
  sport: ['sport', 'football', 'voetbal', 'fussball', 'soccer', 'gym', 'fitness', 'workout', 'running', 'hardlopen', 'basketball', 'tennis', 'cycling', 'fietsen'],
  gaming: ['gaming', 'game', 'games', 'gamer', 'playstation', 'xbox', 'nintendo', 'minecraft', 'roblox', 'fortnite', 'esports'],
  travel: ['travel', 'reizen', 'reisen', 'vacation', 'vakantie', 'urlaub', 'roadtrip', 'trip', 'backpacking', 'explore'],
  food: ['food', 'eten', 'essen', 'cooking', 'koken', 'recipe', 'recept', 'pizza', 'pasta', 'dinner', 'baking', 'bakken'],
  animals: ['animals', 'dieren', 'tiere', 'cat', 'cats', 'kat', 'dog', 'dogs', 'hond', 'puppy', 'kitten', 'horse', 'paard', 'pets'],
  nature: ['nature', 'natuur', 'natur', 'forest', 'bos', 'mountains', 'bergen', 'sea', 'zee', 'beach', 'strand', 'sunset', 'snow', 'sneeuw', 'waterfall'],
  fashion: ['fashion', 'mode', 'outfit', 'ootd', 'style', 'streetwear', 'sneakers'],
  beauty: ['beauty', 'makeup', 'skincare', 'nails', 'hair', 'haar'],
  art: ['art', 'kunst', 'drawing', 'tekenen', 'painting', 'design', 'illustration'],
  photography: ['photography', 'fotografie', 'photo', 'foto', 'camera', 'analog', 'film'],
  film: ['movie', 'movies', 'film', 'series', 'netflix', 'cinema', 'anime'],
  tech: ['tech', 'technology', 'coding', 'programming', 'ai', 'computer', 'pc', 'setup', 'gadgets'],
  cars: ['cars', 'car', 'auto', 'autos', 'motor', 'motorbike', 'f1', 'formula1', 'racing', 'trains', 'treinen'],
  humor: ['funny', 'grappig', 'lustig', 'meme', 'memes', 'humor', 'lol', 'comedy'],
  school: ['school', 'study', 'studeren', 'exam', 'examen', 'toets', 'student', 'learning', 'leren'],
  dance: ['dance', 'dansen', 'tanzen', 'dancing', 'choreo'],
  diy: ['diy', 'crafts', 'knutselen', 'woodworking', 'garden', 'tuin', 'interior', 'interieur'],
  science: ['science', 'wetenschap', 'space', 'ruimte', 'history', 'geschiedenis', 'geography', 'aardrijkskunde', 'nature science'],
  europe: ['europe', 'europa', 'eu', 'netherlands', 'nederland', 'germany', 'deutschland', 'france', 'spain', 'italy', 'balkan'],
};
// Which categories a caption is about (hashtags and plain words).
const WORD_CAT = new Map(); for (const [k, ws] of Object.entries(CATEGORIES)) for (const w of ws) if (!WORD_CAT.has(w)) WORD_CAT.set(w, k);
const catsOf = (caption) => { const out = new Set(); for (const w of String(caption || '').toLowerCase().split(/[^a-z0-9à-ÿ]+/)) { const c = WORD_CAT.get(w); if (c) out.add(c); } return out; };
const catWords = (keys) => new Set((keys || []).flatMap((k) => CATEGORIES[k] || []));
function profile(userId) {
  const c = cache.get(userId);
  if (c && Date.now() - c.at < 5 * 60e3) return c.profile;
  const reset = get('SELECT interests_reset FROM users WHERE id = ?', userId)?.interests_reset || 0;
  const since = Math.max(Date.now() - 60 * 24 * HOUR, reset);
  const close = new Map();
  const add = (id, w) => { if (id && id !== userId) close.set(id, (close.get(id) || 0) + w); };
  for (const r of all('SELECT p.user_id id, COUNT(*) n FROM likes l JOIN posts p ON p.id = l.post_id WHERE l.user_id = ? AND l.created_at > ? GROUP BY p.user_id', userId, since)) add(r.id, r.n * 1);
  for (const r of all('SELECT p.user_id id, COUNT(*) n FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.user_id = ? AND c.created_at > ? GROUP BY p.user_id', userId, since)) add(r.id, r.n * 3);
  for (const r of all('SELECT to_id id, COUNT(*) n FROM messages WHERE from_id = ? AND created_at > ? GROUP BY to_id', userId, since)) add(r.id, Math.min(r.n, 20) * 2);
  for (const r of all('SELECT p.user_id id, SUM(v.completed) n FROM views v JOIN posts p ON p.id = v.post_id WHERE v.user_id = ? AND v.created_at > ? GROUP BY p.user_id', userId, since)) add(r.id, (r.n || 0) * 1.5);
  for (const r of all('SELECT p.user_id id, COUNT(*) n FROM reposts r JOIN posts p ON p.id = r.post_id WHERE r.user_id = ? AND r.created_at > ? GROUP BY p.user_id', userId, since)) add(r.id, r.n * 3);
  // Profile visits, opened posts, shares and sound-on count for the person; skips count against them.
  for (const r of all("SELECT author_id id, kind, COUNT(*) n FROM interactions WHERE user_id = ? AND created_at > ? GROUP BY author_id, kind", userId, since)) add(r.id, Math.min(r.n, 15) * ({ profile: 1.5, open: 1, share: 3, sound: 0.8 }[r.kind] || 0));
  for (const r of all('SELECT p.user_id id, COUNT(*) n, SUM(v.loops) l FROM views v JOIN posts p ON p.id = v.post_id WHERE v.user_id = ? AND v.created_at > ? GROUP BY p.user_id', userId, since)) add(r.id, Math.min(r.l || 0, 20) * 1.5);
  for (const r of all('SELECT p.user_id id, COUNT(*) n FROM views v JOIN posts p ON p.id = v.post_id WHERE v.user_id = ? AND v.skipped = 1 AND v.created_at > ? GROUP BY p.user_id', userId, since)) add(r.id, -Math.min(r.n, 10) * 1.2);
  for (const r of all("SELECT followee_id id FROM follows WHERE follower_id = ? AND status = 'accepted'", userId)) add(r.id, 4);
  // mutual follows are extra close
  for (const r of all("SELECT a.followee_id id FROM follows a JOIN follows b ON b.follower_id = a.followee_id AND b.followee_id = a.follower_id WHERE a.follower_id = ? AND a.status = 'accepted' AND b.status = 'accepted'", userId)) add(r.id, 4);

  const countries = new Map(), tags = new Map(), cats = new Map();
  const liked = all(`SELECT p.id, p.country, p.caption, w FROM (
      SELECT post_id, 1.0 w FROM likes WHERE user_id = ? AND created_at > ?
      UNION ALL SELECT post_id, 2.0 FROM saves WHERE user_id = ? AND created_at > ?
      UNION ALL SELECT post_id, 1.5 FROM comments WHERE user_id = ? AND created_at > ?
      UNION ALL SELECT post_id, 1.2 FROM views WHERE user_id = ? AND completed = 1 AND created_at > ?
      UNION ALL SELECT post_id, 2.5 FROM reposts WHERE user_id = ? AND created_at > ?
    ) x JOIN posts p ON p.id = x.post_id WHERE 1 = 1 AND p.political = 0 AND p.user_id NOT IN (SELECT id FROM users WHERE account_label = 'political')`, userId, since, userId, since, userId, since, userId, since, userId, since);
  // Rewatched, skipped and shared posts (separate queries: SQLite limits how many SELECTs one query may join).
  liked.push(...all('SELECT p.id, p.country, p.caption, 1.0 + MIN(v.loops, 5) * 0.5 w FROM views v JOIN posts p ON p.id = v.post_id WHERE v.user_id = ? AND v.loops > 0 AND v.created_at > ? AND p.political = 0 AND p.user_id NOT IN (SELECT id FROM users WHERE account_label = \'political\')', userId, since));
  liked.push(...all('SELECT p.id, p.country, p.caption, -0.8 w FROM views v JOIN posts p ON p.id = v.post_id WHERE v.user_id = ? AND v.skipped = 1 AND v.created_at > ? AND p.political = 0 AND p.user_id NOT IN (SELECT id FROM users WHERE account_label = \'political\')', userId, since));
  liked.push(...all("SELECT p.id, p.country, p.caption, 2.0 w FROM interactions i JOIN posts p ON p.id = i.post_id WHERE i.user_id = ? AND i.kind = 'share' AND i.created_at > ? AND p.political = 0 AND p.user_id NOT IN (SELECT id FROM users WHERE account_label = 'political')", userId, since));
  const topics = new Map(), known = loadTopics([...new Set(liked.map((r) => r.id))]);
  for (const r of liked) {
    // What the post is really about (AI content index): the strongest signal. Specific topics count most.
    const ci = known.get(r.id);
    if (ci) { ci.topics.forEach((t, i) => topics.set(t, (topics.get(t) || 0) + r.w * (i === 0 ? 1 : i === 1 ? 0.8 : 0.55))); if (ci.cat) cats.set(ci.cat, (cats.get(ci.cat) || 0) + r.w * 0.8); }
    if (r.country) countries.set(r.country, (countries.get(r.country) || 0) + r.w);
    for (const t of tagsOf(r.caption)) tags.set(t, (tags.get(t) || 0) + r.w);
    for (const c of catsOf(r.caption)) cats.set(c, (cats.get(c) || 0) + r.w); // learned categories generalise beyond one exact hashtag
  }
  const me = get('SELECT country FROM users WHERE id = ?', userId);
  if (me?.country) countries.set(me.country, (countries.get(me.country) || 0) + 1);
  const norm = (m) => { const max = Math.max(1, ...m.values()); for (const [k, v] of m) m.set(k, Math.max(-0.5, v / max)); return m; };
  const raw = { close: new Map(close), countries: new Map(countries), tags: new Map(tags), topics: new Map(topics), cats: new Map(cats) };
  let picked = []; try { picked = JSON.parse(get('SELECT picked_interests FROM users WHERE id = ?', userId)?.picked_interests || '[]'); } catch {}
  const pickedWords = catWords(picked);
  for (const r of all('SELECT tag FROM tag_follows WHERE user_id = ?', userId)) pickedWords.add(r.tag); // followed hashtags count like ticked interests
  const p = { picked, pickedWords, topics: norm(topics), cats: norm(cats), raw, close: norm(close), countries: norm(countries), tags: norm(tags), seen: new Set(all('SELECT post_id FROM views WHERE user_id = ? AND created_at > ?', userId, Date.now() - 7 * 24 * HOUR).map((r) => r.post_id)) };
  cache.set(userId, { at: Date.now(), profile: p });
  return p;
}
const forget = (userId) => cache.delete(userId);

// Counts for many posts at once (5 queries per feed instead of 5 per post).
let QC = null, TOPICS = new Map();
// Topics + category from the AI content index, for many posts at once.
function loadTopics(ids, into = new Map()) {
  for (let i = 0; i < ids.length; i += 400) {
    const part = ids.slice(i, i + 400); if (!part.length) continue;
    for (const r of all(`SELECT post_id, category, topics, fun FROM content_index WHERE post_id IN (${part.map((x) => Number(x) || 0).join(',')})`)) { // inlined: the database allows only 100 '?' per query
      let t = []; try { t = JSON.parse(r.topics || '[]'); } catch {}
      into.set(r.post_id, { cat: r.category, topics: t.slice(0, 8), fun: r.fun });
    }
  }
  return into;
}
function loadCounts(ids) {
  if (!ids.length) { QC = new Map(); return; }
  const m = new Map(ids.map((id) => [id, { likes: 0, comments: 0, saves: 0, reposts: 0, n: 0, c: 0 }]));
  const inq = ids.map((x) => Number(x) || 0).join(','); // inlined numbers: the database allows only 100 '?' per query
  for (const r of all(`SELECT post_id id, COUNT(*) n FROM likes WHERE post_id IN (${inq}) GROUP BY post_id`)) m.get(r.id).likes = r.n;
  for (const r of all(`SELECT post_id id, COUNT(*) n FROM comments WHERE status = 'visible' AND post_id IN (${inq}) GROUP BY post_id`)) m.get(r.id).comments = r.n;
  for (const r of all(`SELECT post_id id, COUNT(*) n FROM saves WHERE post_id IN (${inq}) GROUP BY post_id`)) m.get(r.id).saves = r.n;
  for (const r of all(`SELECT post_id id, COUNT(*) n FROM reposts WHERE post_id IN (${inq}) GROUP BY post_id`)) m.get(r.id).reposts = r.n;
  for (const r of all(`SELECT post_id id, COUNT(*) n, SUM(completed) c FROM views WHERE post_id IN (${inq}) GROUP BY post_id`)) { const x = m.get(r.id); x.n = r.n; x.c = r.c || 0; }
  QC = m;
}
function quality(p) {
  const qc = QC?.get(p.id);
  const likes = qc ? qc.likes : get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n;
  const comments = qc ? qc.comments : get('SELECT COUNT(*) n FROM comments WHERE post_id = ? AND status = ?', p.id, 'visible').n;
  const saves = qc ? qc.saves : get('SELECT COUNT(*) n FROM saves WHERE post_id = ?', p.id).n;
  const reposts = qc ? qc.reposts : get('SELECT COUNT(*) n FROM reposts WHERE post_id = ?', p.id).n;
  const v = qc ? { n: qc.n, c: qc.c } : get('SELECT COUNT(*) n, SUM(completed) c FROM views WHERE post_id = ?', p.id);
  const views = Math.max(v.n, likes + comments, 1);
  const engagement = (likes + comments * 3 + saves * 4 + reposts * 5) / views; // per view, so small creators get a fair chance
  const watch = p.is_video && v.n >= 3 ? (v.c || 0) / v.n : 0.5;
  return { raw: likes + comments * 3 + saves * 4 + reposts * 5, score: 0.6 * Math.min(1, engagement) + 0.4 * watch };
}

function score(userId, prof, p, { followingFeed = false } = {}) {
  const hours = Math.max(0, (Date.now() - p.created_at) / HOUR);
  const fresh = 1 / Math.pow(1 + hours / (followingFeed ? 18 : (CUR_W?.freshH ?? 72)), 1.2);
  const q = quality(p);
  const close = prof.close.get(p.user_id) || 0;
  let interest = 0;
  if (p.country) interest += (prof.countries.get(p.country) || 0) * 0.6;
  for (const t of tagsOf(p.caption)) interest = Math.max(interest, (prof.tags.get(t) || 0));
  // Categories the person ticked themselves count as a strong interest.
  for (const c of catsOf(p.caption)) interest = Math.max(interest, (prof.cats?.get(c) || 0) * 0.9);
  if (prof.pickedWords?.size) { const words = String(p.caption || '').toLowerCase().split(/[^a-z0-9à-ÿ]+/); if (words.some((w) => prof.pickedWords.has(w))) interest = Math.max(interest, CUR_W?.picked ?? 1); }
  // Content understanding: does this person like what the post is about (piano, skateboarding, cats…)?
  let topic = 0; const ci = TOPICS.get(p.id);
  if (ci) {
    ci.topics.forEach((t, i) => { topic = Math.max(topic, (prof.topics?.get(t) || 0) * (i === 0 ? 1 : i === 1 ? 0.85 : 0.65)); });
    if (ci.cat) { if (prof.picked?.includes(ci.cat)) topic = Math.max(topic, CUR_W?.picked ?? 1); topic = Math.max(topic, (prof.cats?.get(ci.cat) || 0) * 0.7); }
    if (ci.topics.some((t) => prof.pickedWords?.has(t))) topic = Math.max(topic, CUR_W?.picked ?? 1);
  }
  const seenPenalty = prof.seen.has(p.id) ? (CUR_W?.seen ?? 0.15) : 1;
  const own = p.user_id === userId ? 0.6 : 1;
  const aiMade = p.ai_generated || p.ai_detected >= 0.8 ? (followingFeed ? 0.85 : 0.5) : 1; // AI-made content is boosted less
  const W = CUR_W || {};
  // Politics: political posts and posts by political accounts are shown, but never boosted – not by likes,
  // closeness, interests or how well they do. They get the same neutral score for everyone (only freshness counts).
  if (p.political || POLITICAL?.has(p.user_id)) return 0.6 * fresh * seenPenalty * own * (0.9 + Math.random() * 0.2);
  const funF = ci?.fun ? 0.7 + ci.fun * 0.06 : 1; // AI fun score: dull posts sink a bit, great ones rise
  const s = funF * (0.35 + topic * (W.topic ?? 1.8) + close * (W.close ?? 0.5) + interest * (W.interest ?? 1.4) + q.score * (W.quality ?? 0.8) + Math.log10(1 + q.raw) * 0.25) * fresh * seenPenalty * own * aiMade;
  return s * (0.9 + Math.random() * 0.2); // a little randomness keeps the feed alive
}

// Rank and spread: max 2 posts of the same person in a row, and every 6th item may be an "explore" pick.
// ---------- A/B test of weights on real users ----------
// Half of the users (odd id) get the "B" weights the owner is testing; the rest keep "A". Kring HQ compares how
// both groups like, watch and skip, so the algorithm is tuned on real behaviour. globalThis.__KRING_W is used by the simulation.
let CUR_W = null, POLITICAL = null;
export function weightsFor(userId) {
  if (globalThis.__KRING_W) return globalThis.__KRING_W;
  let a = {}, b = null;
  try { a = JSON.parse(get("SELECT v FROM meta WHERE k = 'algo_a'")?.v || '{}'); b = JSON.parse(get("SELECT v FROM meta WHERE k = 'algo_b'")?.v || 'null'); } catch {}
  return b && userId % 2 === 1 ? { ...a, ...b } : a;
}
export const groupOf = (userId) => (userId % 2 === 1 ? 'B' : 'A');
function rank(userId, posts, opts = {}) {
  CUR_W = weightsFor(userId);
  POLITICAL = new Set(all("SELECT id FROM users WHERE account_label = 'political'").map((r) => r.id));
  const prof = profile(userId);
  const pref = get('SELECT hide_ai, less_politics FROM users WHERE id = ?', userId) || {};
  posts = posts.filter((p) => !(pref.hide_ai && (p.ai_generated || p.ai_detected >= 0.8)) && !(pref.less_politics && p.political && !opts.followingFeed));
  const ids = [...new Set(posts.map((p) => p.id))];
  TOPICS = loadTopics(ids); for (let i = 0; i < ids.length; i += 400) { loadCounts(ids.slice(i, i + 400)); if (i === 0 && ids.length > 400) { const first = QC; loadCounts(ids.slice(400)); for (const [k, v] of first) QC.set(k, v); break; } }
  const scored = posts.map((p) => ({ p, s: score(userId, prof, p, opts) })).sort((a, b) => b.s - a.s);
  QC = null;
  const out = [], hold = [];
  for (const it of scored) {
    const last2 = out.slice(-2).map((x) => x.p.user_id);
    if (last2.length === 2 && last2.every((u) => u === it.p.user_id)) hold.push(it);
    else { out.push(it); while (hold.length && out.slice(-1)[0].p.user_id !== hold[0].p.user_id) out.push(hold.shift()); }
  }
  return out.concat(hold).map((x) => x.p);
}

// What the algorithm thinks you like – shown to the user ("Your interests"), so the feed is never a black box.
function interests(userId) {
  forget(userId);
  const p = profile(userId);
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return { tags: top(p.raw.tags, 15).map(([k, v]) => ({ tag: k, score: Math.round(v * 10) / 10 })),
    countries: top(p.raw.countries, 10).map(([k, v]) => ({ code: k, score: Math.round(v * 10) / 10 })),
    people: top(p.raw.close, 8).map(([id, v]) => ({ id, score: Math.round(v * 10) / 10 })) };
}
// Extra candidates for For you: besides the newest posts, older (up to 14 days) unseen posts about the person's
// favourite categories, so good matching posts don't drop out just because many new posts arrived.
function interestWords(userId, max = 12) {
  const prof = profile(userId);
  const topCats = [...prof.cats.entries()].filter(([, v]) => v > 0.2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  const cats = [...new Set([...prof.picked, ...topCats])];
  return cats.flatMap((c) => (CATEGORIES[c] || []).slice(0, 4)).slice(0, max);
}
function extraCandidates(userId, base, sinceMs, limit = 250) {
  const have = new Set(base.map((p) => p.id)), out = [];
  // Posts the AI content index filed under the person's favourite topics (works without any hashtag).
  const prof = profile(userId);
  const favTopics = [...(prof.topics || new Map()).entries()].filter(([, v]) => v > 0.25).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
  if (favTopics.length) {
    const rows = all(`SELECT p.* FROM posts p JOIN content_index c ON c.post_id = p.id WHERE p.user_id != ? AND p.created_at > ? AND p.kind IN ('photo','reel') AND p.status = 'ready' AND p.audience = 'public' AND p.album_id IS NULL
      AND (${favTopics.map(() => 'c.topics LIKE ?').join(' OR ')}) AND p.id NOT IN (SELECT post_id FROM views WHERE user_id = ?) ORDER BY p.created_at DESC LIMIT ${Number(limit)}`, userId, sinceMs, ...favTopics.map((t) => '%"' + t + '"%'), userId);
    for (const r of rows) if (!have.has(r.id)) { have.add(r.id); out.push(r); }
  }
  const words = interestWords(userId); if (!words.length) return out;
  const where = words.map(() => 'lower(p.caption) LIKE ?').join(' OR ');
  const rows = all(`SELECT p.* FROM posts p WHERE p.user_id != ? AND p.created_at > ? AND p.kind IN ('photo','reel') AND p.status = 'ready' AND p.audience = 'public' AND p.album_id IS NULL
    AND (${where}) AND p.id NOT IN (SELECT post_id FROM views WHERE user_id = ?) ORDER BY p.created_at DESC LIMIT ${Number(limit)}`, userId, sinceMs, ...words.map((w) => '%' + w + '%'), userId);
  return out.concat(rows.filter((p) => !have.has(p.id)));
}
// ---------- Algorithm report (Kring HQ → user data) ----------
// A readable picture of what the algorithm has learned about one person, rebuilt every 24 hours.
const AMS_HOUR = new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' });
function report(userId, prev = null) {
  forget(userId);
  const p = profile(userId), DAY = 24 * HOUR, since = Date.now() - 60 * DAY;
  const pos = (m, n) => [...m.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
  const scale = (list) => { const max = Math.max(1e-9, ...list.map(([, v]) => v)); return list.map(([k, v]) => [k, Math.round((v / max) * 100)]); };
  const prevTopics = new Map((prev?.topics || []).map((t) => [t.name, t.score]));
  const topics = scale(pos(p.raw.topics, 14)).map(([name, score]) => ({ name, score, change: prevTopics.has(name) ? score - prevTopics.get(name) : null, isNew: !!prev && !prevTopics.has(name) }));
  const avoid = [...p.raw.topics.entries()].filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).slice(0, 6).map(([name]) => name);
  const cats = scale(pos(p.raw.cats, 10)).map(([name, score]) => ({ name, score, picked: p.picked.includes(name) }));
  for (const c of p.picked) if (!cats.some((x) => x.name === c)) cats.push({ name: c, score: 0, picked: true });
  const people = scale(pos(p.raw.close, 8)).map(([id, score]) => { const u = get('SELECT id, username, display_name, avatar, verified FROM users WHERE id = ?', id); return u ? { id, username: u.username, displayName: u.display_name, avatar: u.avatar, verified: !!u.verified, score } : null; }).filter(Boolean);
  const v = get('SELECT COUNT(*) n, SUM(completed) done, SUM(loops) loops, SUM(skipped) skips, SUM(COALESCE(duration_ms, ms)) ms FROM views WHERE user_id = ? AND created_at > ?', userId, since) || {};
  const c = (sql) => get(sql, userId, since)?.n || 0;
  const signals = { views: v.n || 0, completed: v.done || 0, rewatches: v.loops || 0, skips: v.skips || 0, watchMinutes: Math.round((v.ms || 0) / 60000),
    likes: c('SELECT COUNT(*) n FROM likes WHERE user_id = ? AND created_at > ?'), saves: c('SELECT COUNT(*) n FROM saves WHERE user_id = ? AND created_at > ?'),
    comments: c('SELECT COUNT(*) n FROM comments WHERE user_id = ? AND created_at > ?'), shares: c("SELECT COUNT(*) n FROM interactions WHERE user_id = ? AND kind = 'share' AND created_at > ?"),
    profileVisits: c("SELECT COUNT(*) n FROM interactions WHERE user_id = ? AND kind = 'profile' AND created_at > ?") };
  const hours = Array(24).fill(0);
  for (const r of all('SELECT created_at FROM views WHERE user_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 5000', userId, Date.now() - 30 * DAY)) hours[Number(AMS_HOUR.format(new Date(r.created_at)))]++;
  const kinds = get("SELECT SUM(CASE WHEN p.is_video = 1 THEN 1 ELSE 0 END) vid, COUNT(*) n FROM views v JOIN posts p ON p.id = v.post_id WHERE v.user_id = ? AND v.created_at > ?", userId, since) || {};
  const u = get('SELECT interests_reset, hide_ai, less_politics, chrono_feed FROM users WHERE id = ?', userId) || {};
  const strength = Math.min(100, Math.round(Math.log10(1 + signals.likes * 2 + signals.completed + signals.saves * 3 + signals.shares * 3 + signals.rewatches) * 40));
  return { generatedAt: Date.now(), group: groupOf(userId), strength, topics, avoid, categories: cats.slice(0, 10), pickedCategories: p.picked,
    followedTags: all('SELECT tag FROM tag_follows WHERE user_id = ?', userId).map((r) => r.tag), hashtags: scale(pos(p.raw.tags, 10)).map(([name, score]) => ({ name, score })),
    countries: scale(pos(p.raw.countries, 6)).map(([code, score]) => ({ code, score })), people, signals,
    completionRate: signals.views ? Math.round((signals.completed / signals.views) * 100) : 0, skipRate: signals.views ? Math.round((signals.skips / signals.views) * 100) : 0,
    videoShare: kinds.n ? Math.round(((kinds.vid || 0) / kinds.n) * 100) : 0, hours,
    settings: { resetAt: u.interests_reset || null, hideAi: !!u.hide_ai, lessPolitics: !!u.less_politics, chronological: !!u.chrono_feed } };
}
export { rank, forget, tagsOf, interests, extraCandidates, report };
