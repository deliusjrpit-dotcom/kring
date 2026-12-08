// AI moderation client. Talks to the local "ai" service (see /ai). Free, runs on your own machine.
// If the AI service is off, Kring keeps working: only the word list below is used then.
const fs = require('node:fs');
const path = require('node:path');

const AI_URL = process.env.AI_URL || '';               // e.g. http://ai:8000
const T_TEXT_BLOCK = Number(process.env.AI_TEXT_BLOCK || 0.92);
const T_TEXT_REVIEW = Number(process.env.AI_TEXT_REVIEW || 0.75);
const T_IMG_BLOCK = Number(process.env.AI_IMAGE_BLOCK || 0.6);
const T_IMG_REVIEW = Number(process.env.AI_IMAGE_REVIEW || 0.35);

// Extra words you never want to see (one per line, lowercase). Edit moderation-words.txt.
let words = [];
const WORDS_FILE = path.join(__dirname, '..', 'moderation-words.txt');
function loadWords() {
  try {
    words = fs.readFileSync(WORDS_FILE, 'utf8').split('\n').map((w) => w.trim().toLowerCase()).filter((w) => w && !w.startsWith('#'));
  } catch { words = []; }
}
loadWords();
fs.watchFile(WORDS_FILE, { interval: 5000 }, loadWords);

async function call(pathname, init) {
  if (!AI_URL) return null;
  try {
    const r = await fetch(AI_URL + pathname, { ...init, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

// Returns { verdict: 'ok' | 'review' | 'block', score, note }
// Word list matching: phrases match anywhere, single words match whole words,
// and long words (7+ letters) also match inside compounds ("vuilekankerlijer").
function wordHit(text) {
  const low = String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const tokens = low.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const spaced = ' ' + tokens.join(' ') + ' ';
  return words.find((w) => (w.includes(' ') ? spaced.includes(' ' + w + ' ') : tokens.some((t) => t === w || (w.length >= 7 && t.includes(w)))));
}

async function checkText(text) {
  const hit = wordHit(text);
  if (hit) return { verdict: 'block', score: 1, note: 'word list' };
  const r = await call('/text', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 2000) }) });
  if (!r) return { verdict: 'ok', score: 0, note: 'ai offline' };
  const s = r.toxic;
  // The model is unreliable on very short texts ("Schön!" scores 96%), so short texts need a near-certain score.
  const short = String(text).trim().split(/\s+/).length <= 3;
  if (short) return { verdict: s >= 0.99 ? 'block' : s >= 0.975 ? 'review' : 'ok', score: s, note: `toxicity ${Math.round(s * 100)}% (short text)` };
  return { verdict: s >= T_TEXT_BLOCK ? 'block' : s >= T_TEXT_REVIEW ? 'review' : 'ok', score: s, note: `toxicity ${Math.round(s * 100)}%` };
}

async function checkImageFiles(files) {
  let worst = { verdict: 'ok', score: 0, note: '' };
  for (const f of files) {
    const fd = new FormData();
    fd.append('file', new Blob([fs.readFileSync(f)], { type: 'image/jpeg' }), 'image.jpg');
    const r = await call('/image', { method: 'POST', body: fd });
    if (!r) return { verdict: 'ok', score: 0, note: 'ai offline' };
    const s = Math.max(r.explicit, r.suggestive * 0.6);
    if (s > worst.score) {
      worst = { verdict: r.explicit >= T_IMG_BLOCK ? 'block' : s >= T_IMG_REVIEW ? 'review' : 'ok', score: s, note: `nudity ${Math.round(s * 100)}% ${(r.labels || []).join(', ')}`.trim() };
    }
  }
  return worst;
}

async function status() {
  const r = await call('/health', {});
  return { configured: !!AI_URL, online: !!(r && r.ok), wordCount: words.length };
}

module.exports = { checkText, checkImageFiles, status };
