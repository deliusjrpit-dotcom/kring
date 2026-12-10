// The Kring AI team (runs on Cloudflare Workers AI, or your own Ollama server if LLM_URL is set):
//  - Guardian  checks every upload, comment and message (local vision + text models, see moderation.js)
//  - Judge     handles user reports
//  - Shield    stops spam and bot accounts
//  - Verify    advises on verification-badge requests
//  - Helper    answers user questions in the app
//  - Analyst   writes a daily report for the owner
//  - Bot Hunter finds bot accounts, blocks clear ones and sends doubtful ones to the queue
//  - Curator   lets the AI accounts post free-to-use videos (Wikimedia Commons) as spins
// Judge, Verify, Helper and Analyst use Mistral (made in France): on your own Ollama server if LLM_URL is set, otherwise through Cloudflare Workers AI.
// Without Ollama they fall back to simple rules, and anything unclear goes to the owner.
import { get, all, run } from './db.js';
let ENV = {};
export const setEnv = (e) => { ENV = e; };
const CF_MODEL = () => ENV.LLM_MODEL_CF || '@cf/mistralai/mistral-small-3.1-24b-instruct';

const LLM_URL = () => ENV.LLM_URL || '';            // your own Ollama server (optional)
const LLM_MODEL = () => ENV.LLM_MODEL || 'mistral';
const AGENTS = {
  guardian: 'AI Guardian', judge: 'AI Judge', shield: 'AI Shield',
  verify: 'AI Verify', helper: 'AI Helper', analyst: 'AI Analyst', bothunter: 'AI Bot Hunter', curator: 'AI Curator', editor: 'AI Editor',
};

async function llm(system, user, json = true, timeoutMs = 60000) {
  const parse = (text) => {
    if (text && typeof text === 'object') return json ? text : JSON.stringify(text);
    if (!json) return String(text || '').trim() || null;
    const m = String(text || '').match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  };
  try {
    if (LLM_URL()) {
      const r = await fetch(LLM_URL() + '/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: LLM_MODEL(), stream: false, format: json ? 'json' : undefined, options: { temperature: 0.1 },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) return null;
      return parse((await r.json()).message?.content);
    }
    if (!ENV.AI || ENV.AI_TEAM === 'off') return null;
    const out = await Promise.race([
      ENV.AI.run(CF_MODEL(), { messages: [{ role: 'system', content: system + (json ? '\nReply with JSON only.' : '') }, { role: 'user', content: user }], max_tokens: 400, temperature: 0.1 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs)),
    ]);
    return parse(out?.response ?? out);
  } catch { return null; }
}

async function llmStatus() {
  if (LLM_URL()) {
    try {
      const r = await fetch(LLM_URL() + '/api/tags', { signal: AbortSignal.timeout(4000) });
      const j = await r.json();
      return { configured: true, online: true, modelReady: (j.models || []).some((m) => m.name.split(':')[0] === LLM_MODEL().split(':')[0]), model: LLM_MODEL() };
    } catch { return { configured: true, online: false, model: LLM_MODEL() }; }
  }
  const on = !!ENV.AI && ENV.AI_TEAM !== 'off';
  return { configured: on, online: on, modelReady: on, model: on ? CF_MODEL().split('/').pop() + ' (Cloudflare Workers AI)' : 'off' };
}

function log(agent, action, target, details) {
  run('INSERT INTO mod_log (actor_id, actor_name, action, target, details, created_at) VALUES (NULL, ?, ?, ?, ?, ?)',
    AGENTS[agent] || agent, action, target || null, details ? String(details).slice(0, 1000) : null, Date.now());
}

const RULES = `Kring community rules:
1. No nudity or sexual content.
2. No hate speech, slurs or attacks on people for who they are.
3. No bullying, harassment, threats or encouraging self-harm.
4. No violence or gore meant to shock.
5. No spam, scams or fake accounts.
6. No impersonation of other people.
7. No illegal content (drugs sales, weapons sales, stolen data, etc).
8. Users must be 16 or older.
Jokes between friends, swearing that is not aimed at a person, and criticism are allowed.`;

// ---------- Judge ----------
// ctx = { reason, details, content, authorStrikes }
async function judge(ctx) {
  const r = await llm(
    `You are AI Judge, the moderator of the social app Kring. Decide on a user report fairly and carefully.
${RULES}
Answer ONLY with JSON: {"action":"remove"|"warn"|"dismiss"|"escalate","confidence":0..1,"reason":"one short sentence in English"}.
Use "remove" for clear rule breaks, "warn" for mild ones, "dismiss" when nothing is wrong, "escalate" if unsure, if it involves a minor, a threat to someone's life, or anything illegal.`,
    `Report reason: ${ctx.reason}\nReporter's note: ${ctx.details || '(none)'}\nReported content (${ctx.type}): """${String(ctx.content).slice(0, 3000)}"""\nAI Guardian score: ${ctx.guardian || 'none'}\nAuthor's strikes in the last 30 days: ${ctx.authorStrikes}`);
  if (!r || !['remove', 'warn', 'dismiss', 'escalate'].includes(r.action)) return { action: 'escalate', confidence: 0, reason: 'AI Judge is offline – needs a human.' };
  const conf = Math.max(0, Math.min(1, Number(r.confidence) || 0));
  // Never act alone on serious or uncertain cases.
  if (conf < 0.8 || ['minor', 'selfharm', 'illegal', 'threat'].includes(ctx.reason)) return { action: 'escalate', confidence: conf, reason: String(r.reason || '').slice(0, 300) };
  return { action: r.action, confidence: conf, reason: String(r.reason || '').slice(0, 300) };
}

// ---------- Verify ----------
async function verifyAdvice(req, user, stats) {
  const r = await llm(
    `You are AI Verify for the social app Kring. Kring gives a verification badge only to well-known people, creators, brands or organisations, to show the account is really them.
Answer ONLY with JSON: {"recommend":"approve"|"reject"|"unsure","reason":"two short sentences in English for the owner"}.
Be strict: being popular on Kring alone is not enough. Watch for impersonation (a famous name with a brand-new, empty account).`,
    `Request category: ${req.category}\nWhy they say they are notable: ${req.reason}\nLinks they gave: ${req.links}\nKring account: @${user.username} ("${user.display_name}"), bio: "${user.bio}", account age: ${stats.ageDays} days, posts: ${stats.posts}, followers: ${stats.followers}`);
  if (!r || !['approve', 'reject', 'unsure'].includes(r.recommend)) return null;
  return `${r.recommend.toUpperCase()}: ${String(r.reason || '').slice(0, 400)}`;
}

// ---------- Helper ----------
const HELP = `Facts about Kring:
- Kring is a social app for photos, spins and moments (24-hour posts), made in Europe. Data is stored in the EU. No selling of data.
- Post: tap + at the bottom. Choose photo or video. A video becomes a spin (max 90 seconds, max 60 MB).
- Audience per post: Everyone, Followers, or one of your Circles (your own lists of people, set them up in Profile > Circles).
- Time capsule: when posting, set "Unlock on" to a date; until then others only see a locked card.
- Passport: add a country to a post; the flag is collected on your profile.
- Shared albums: Profile > Albums. Create one, share the join code with friends, everyone adds photos/spins, then tap "Play recap" for an automatic slideshow with music.
- Private account: Settings > Private account. Then people must request to follow you.
- Block or report: the ··· menu on a post or profile.
- Verification badge: for well-known people. Settings > Request verification.
- Download your data or delete your account: Settings.
- Forgot password: ask the app owner via Settings > Contact; they can give you a reset link after checking your recovery e-mail or phone number (add them in Settings > Account recovery, a Proton Mail address is recommended).
- If your post was removed or you were banned, you can appeal in the notice you got; a human (the owner) reviews every appeal.
- Kring is run by an AI team (Guardian, Judge, Shield, Verify, Helper, Analyst) with a human owner.`;

async function helper(question, history) {
  const conv = (history || []).slice(-6).map((m) => `${m.role === 'user' ? 'User' : 'Helper'}: ${String(m.text).slice(0, 500)}`).join('\n');
  const r = await llm(
    `You are AI Helper, the friendly support assistant inside the social app Kring. Answer short (max 4 sentences), in the same language as the user. Only use the facts below; if you don't know, say the owner can help via Settings > Contact. Never ask for passwords. You are an AI, say so if asked.\n${HELP}`,
    `${conv}\nUser: ${String(question).slice(0, 800)}\nHelper:`, false, 90000);
  return r || null;
}

// ---------- Shield (rules, no LLM needed) ----------
const HOUR = 3600e3;
function shieldCheck(userId, what) {
  const u = get('SELECT id, username, created_at, role FROM users WHERE id = ?', userId);
  if (!u || u.role !== 'user') return null;
  const since = Date.now() - HOUR;
  const young = Date.now() - u.created_at < 3 * 24 * HOUR;
  const counts = {
    post: get('SELECT COUNT(*) n FROM posts WHERE user_id = ? AND created_at > ?', userId, since).n,
    comment: get('SELECT COUNT(*) n FROM comments WHERE user_id = ? AND created_at > ?', userId, since).n,
    follow: get('SELECT COUNT(*) n FROM follows WHERE follower_id = ? AND created_at > ?', userId, since).n,
    message: get('SELECT COUNT(*) n FROM messages WHERE from_id = ? AND created_at > ?', userId, since).n,
  };
  const limits = young ? { post: 12, comment: 40, follow: 60, message: 40 } : { post: 40, comment: 150, follow: 200, message: 150 };
  let reason = null;
  if (counts[what] > limits[what]) reason = `${counts[what]} ${what}s in one hour`;
  if (!reason && what === 'comment') {
    const dup = get(`SELECT text, COUNT(*) n FROM comments WHERE user_id = ? AND created_at > ? GROUP BY text ORDER BY n DESC LIMIT 1`, userId, since);
    if (dup && dup.n >= 6) reason = `same comment posted ${dup.n} times`;
  }
  if (!reason) return null;
  const until = Date.now() + 24 * HOUR;
  run('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?', until, 'Automatic 24-hour lock: this looks like spam (' + reason + ').', userId);
  run('DELETE FROM sessions WHERE user_id = ?', userId);
  log('shield', 'auto-lock 24h', '@' + u.username, reason);
  return reason;
}

// ---------- Analyst ----------
async function dailyReport(force = false) {
  const day = new Date().toISOString().slice(0, 10);
  if (!force && get('SELECT id FROM ai_reports WHERE day = ?', day)) return null;
  const since = Date.now() - 24 * HOUR;
  const n = (sql, ...a) => get(sql, ...a).n;
  const stats = {
    users_total: n('SELECT COUNT(*) n FROM users'),
    users_new: n('SELECT COUNT(*) n FROM users WHERE created_at > ?', since),
    active_24h: n('SELECT COUNT(*) n FROM users WHERE last_seen > ?', since),
    posts_new: n("SELECT COUNT(*) n FROM posts WHERE created_at > ? AND kind = 'photo'", since),
    reels_new: n("SELECT COUNT(*) n FROM posts WHERE created_at > ? AND kind = 'reel'", since),
    comments_new: n('SELECT COUNT(*) n FROM comments WHERE created_at > ?', since),
    reports_new: n('SELECT COUNT(*) n FROM reports WHERE created_at > ?', since),
    reports_open: n("SELECT COUNT(*) n FROM reports WHERE status = 'open'"),
    appeals_open: n("SELECT COUNT(*) n FROM appeals WHERE status = 'open'"),
    verify_open: n("SELECT COUNT(*) n FROM verify_requests WHERE status = 'open'"),
    ai_actions: n('SELECT COUNT(*) n FROM mod_log WHERE actor_id IS NULL AND created_at > ?', since),
    banned_now: n('SELECT COUNT(*) n FROM users WHERE banned_until > ?', Date.now()),
  };
  const recent = all('SELECT actor_name, action, target, details FROM mod_log WHERE created_at > ? ORDER BY id DESC LIMIT 25', since)
    .map((l) => `${l.actor_name}: ${l.action} ${l.target || ''} ${l.details || ''}`).join('\n');
  let summary = await llm('You are AI Analyst for the social app Kring. Write a short daily briefing for the owner in English: 3 to 6 bullet points starting with "- ", plain words, mention what needs the owner\'s attention first.',
    `Stats for the last 24 hours (JSON): ${JSON.stringify(stats)}\nRecent AI team actions:\n${recent || '(none)'}`, false);
  if (!summary) {
    summary = [
      stats.appeals_open ? `- ${stats.appeals_open} appeal(s) wait for you.` : null,
      stats.reports_open ? `- ${stats.reports_open} report(s) need a human decision.` : null,
      stats.verify_open ? `- ${stats.verify_open} verification request(s) to review.` : null,
      `- ${stats.users_new} new user(s), ${stats.active_24h} active in the last 24 hours (${stats.users_total} total).`,
      `- ${stats.posts_new} photo(s), ${stats.reels_new} spin(s) and ${stats.comments_new} comment(s) posted.`,
      `- The AI team took ${stats.ai_actions} action(s).`,
    ].filter(Boolean).join('\n');
  }
  run('INSERT INTO ai_reports (day, stats, summary, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET stats = excluded.stats, summary = excluded.summary, created_at = excluded.created_at',
    day, JSON.stringify(stats), summary, Date.now());
  log('analyst', 'daily report', day, null);
  return summary;
}

export { AGENTS, llm, llmStatus, log, judge, verifyAdvice, helper, shieldCheck, dailyReport };
