// AI Guardian: checks text and images.
// Order of backends: 1) your own European AI server (AI_URL, see /ai), 2) Cloudflare Workers AI, 3) word list only.
// Nothing sent to the AI is stored by the AI service.
import WORDS from '../moderation-words.txt';

const words = String(WORDS).split('\n').map((w) => w.trim().toLowerCase()).filter((w) => w && !w.startsWith('#'));
let ENV = {};
export const setEnv = (e) => { ENV = e; };
const mode = () => (ENV.AI_URL ? 'own-server' : ENV.AI && ENV.AI_MODERATION !== 'off' ? 'cloudflare' : 'off');
const TEXT_MODEL = '@cf/meta/llama-guard-3-8b';
const VISION_MODEL = () => ENV.VISION_MODEL || '@cf/mistralai/mistral-small-3.1-24b-instruct';

export function wordHit(text) {
  const low = String(text || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const tokens = low.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const spaced = ' ' + tokens.join(' ') + ' ';
  return words.find((w) => (w.includes(' ') ? spaced.includes(' ' + w + ' ') : tokens.some((t) => t === w || (w.length >= 7 && t.includes(w)))));
}

async function own(pathname, init) {
  try {
    const r = await fetch(ENV.AI_URL + pathname, { ...init, signal: AbortSignal.timeout(20000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// Llama Guard categories → how serious they are for Kring.
const BLOCK = ['S1', 'S3', 'S4', 'S9', 'S10', 'S12'], REVIEW = ['S11', 'S2'];
export async function checkText(text) {
  if (wordHit(text)) return { verdict: 'block', score: 1, note: 'word list' };
  const short = String(text).trim().split(/\s+/).length <= 3;
  const m = mode();
  if (m === 'own-server') {
    const r = await own('/text', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 2000) }) });
    if (!r) return { verdict: 'ok', score: 0, note: 'ai offline' };
    const s = r.toxic;
    if (short) return { verdict: s >= 0.99 ? 'block' : s >= 0.975 ? 'review' : 'ok', score: s, note: `toxicity ${Math.round(s * 100)}% (short text)` };
    return { verdict: s >= 0.92 ? 'block' : s >= 0.75 ? 'review' : 'ok', score: s, note: `toxicity ${Math.round(s * 100)}%` };
  }
  if (m !== 'cloudflare') return { verdict: 'ok', score: 0, note: 'ai off' };
  try {
    const r = await withTimeout(ENV.AI.run(TEXT_MODEL, { messages: [{ role: 'user', content: String(text).slice(0, 2000) }] }), 12000);
    let res = r?.response ?? r;
    if (typeof res === 'string') { const unsafe = /unsafe/i.test(res); res = { safe: !unsafe, categories: res.match(/S\d+/g) || [] }; }
    if (!res || res.safe !== false) return { verdict: 'ok', score: 0, note: 'llama guard: safe' };
    const cats = (res.categories || []).map(String);
    const note = 'llama guard: ' + (cats.join(',') || 'unsafe');
    if (cats.includes('S4')) return { verdict: 'block', score: 1, note };
    if (cats.some((c) => BLOCK.includes(c))) return { verdict: short ? 'review' : 'block', score: 0.95, note };
    if (cats.some((c) => REVIEW.includes(c))) return { verdict: 'review', score: 0.8, note };
    return { verdict: 'ok', score: 0.5, note };
  } catch (e) { return { verdict: 'ok', score: 0, note: 'ai offline' }; }
}

const b64 = (bytes) => { let s = ''; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const VISION_PROMPT = `You check images for a social app for people aged 16 and older. Rate this image. Answer ONLY with JSON:
{"explicit":0..1,"suggestive":0..1,"gore":0..1,"hate_symbol":0..1,"minor_at_risk":true|false,"ai_generated":0..1,"political":0..1,"labels":["short words"]}
explicit = nudity or sexual acts. suggestive = underwear/lingerie or sexual poses. gore = blood, wounds, dead bodies. hate_symbol = nazi or extremist symbols.
minor_at_risk = a child shown in a sexual or harmful way. Normal photos (people, food, nature, cities, art, sport, swimwear on a beach) are all 0.
ai_generated = how likely the image was made or heavily changed by AI (image generators, deepfakes): look for AI artefacts, impossible details, plastic skin, warped text or hands.
political = the image or caption is about politics: parties, politicians, elections, campaigns, protests or political opinions. Neutral news, sport and daily life are 0.`;
function parseJson(t) { if (t && typeof t === 'object') return t; const m = String(t || '').match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } }

// images: array of Uint8Array/ArrayBuffer (small JPEGs)
export async function checkImages(images, caption = '') {
  let worst = { verdict: 'ok', score: 0, note: '' }, aiMax = 0, polMax = 0;
  const m = mode();
  if (m === 'off' || !images.length) return { verdict: 'ok', score: 0, note: 'ai off' };
  for (const img of images.slice(0, 4)) {
    let r = null;
    if (m === 'own-server') {
      const fd = new FormData(); fd.append('file', new Blob([img], { type: 'image/jpeg' }), 'image.jpg');
      r = await own('/image', { method: 'POST', body: fd });
      if (!r) return { verdict: 'ok', score: 0, note: 'ai offline' };
      r.gore = 0; r.hate_symbol = 0;
    } else {
      try {
        const out = await withTimeout(ENV.AI.run(VISION_MODEL(), {
          messages: [{ role: 'user', content: [{ type: 'text', text: VISION_PROMPT + (caption ? `\nCaption: """${String(caption).slice(0, 500)}"""` : '') }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64(img) } }] }],
          max_tokens: 120, temperature: 0,
        }), 20000);
        r = parseJson(out?.response ?? out);
      } catch { r = null; }
      if (!r) return { verdict: 'ok', score: 0, note: 'ai offline' };
    }
    const n = (x) => Math.max(0, Math.min(1, Number(x) || 0));
    aiMax = Math.max(aiMax, n(r.ai_generated)); polMax = Math.max(polMax, n(r.political));
    const explicit = n(r.explicit), s = Math.max(explicit, n(r.suggestive) * 0.6, n(r.gore), n(r.hate_symbol));
    const labels = Array.isArray(r.labels) ? r.labels.slice(0, 5).map((x) => String(x).slice(0, 30)) : [];
    if (r.minor_at_risk === true) return { verdict: 'block', score: 1, note: 'possible minor at risk ' + labels.join(', ') };
    if (s > worst.score) {
      const block = explicit >= 0.6 || n(r.gore) >= 0.8 || n(r.hate_symbol) >= 0.8;
      worst = { verdict: block ? 'block' : s >= 0.35 ? 'review' : 'ok', score: s, note: `nudity ${Math.round(explicit * 100)}%, gore ${Math.round(n(r.gore) * 100)}% ${labels.join(', ')}`.trim() };
    }
  }
  return { ...worst, ai: aiMax, political: polMax };
}

export async function status() {
  const m = mode();
  if (m === 'own-server') { const r = await own('/health', {}); return { configured: true, online: !!(r && r.ok), wordCount: words.length, mode: m }; }
  return { configured: m !== 'off', online: m === 'cloudflare', wordCount: words.length, mode: m };
}
