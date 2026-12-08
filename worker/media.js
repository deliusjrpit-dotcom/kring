// Media storage: photos, videos and sounds are kept in SQLite-backed Durable Objects
// in the EU jurisdiction, split into 1 MB chunks and spread over a few "shards".
// Photos and videos are already resized/encoded in the user's browser; here we only check and store them.
import { DurableObject } from 'cloudflare:workers';

const CHUNK = 1024 * 1024;
export const SHARDS = 8;
export const TYPES = { jpg: 'image/jpeg', mp4: 'video/mp4', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', bin: 'application/octet-stream' };
export const NAME_RE = /^[a-f0-9]{32}\.(jpg|mp4|webm|m4a|mp3|ogg|wav|bin)$/;

export class MediaStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS files (name TEXT PRIMARY KEY, type TEXT NOT NULL, size INTEGER NOT NULL, chunks INTEGER NOT NULL, created_at INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (name TEXT NOT NULL, i INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (name, i))');
  }
  async fetch(request) {
    const url = new URL(request.url);
    const name = url.searchParams.get('name') || '';
    if (!NAME_RE.test(name)) return new Response('bad name', { status: 400 });
    if (request.method === 'PUT') {
      const buf = new Uint8Array(await request.arrayBuffer());
      const n = Math.max(1, Math.ceil(buf.length / CHUNK));
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('DELETE FROM chunks WHERE name = ?', name);
        for (let i = 0; i < n; i++) this.sql.exec('INSERT INTO chunks (name, i, data) VALUES (?, ?, ?)', name, i, buf.slice(i * CHUNK, (i + 1) * CHUNK).buffer);
        this.sql.exec('INSERT OR REPLACE INTO files (name, type, size, chunks, created_at) VALUES (?, ?, ?, ?, ?)', name, url.searchParams.get('type') || 'application/octet-stream', buf.length, n, Date.now());
      });
      return new Response('ok');
    }
    if (request.method === 'DELETE') {
      this.ctx.storage.transactionSync(() => { this.sql.exec('DELETE FROM chunks WHERE name = ?', name); this.sql.exec('DELETE FROM files WHERE name = ?', name); });
      return new Response('ok');
    }
    const f = this.sql.exec('SELECT * FROM files WHERE name = ?', name).toArray()[0];
    if (!f) return new Response('not found', { status: 404 });
    let start = 0, end = f.size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
    if (range && (range[1] || range[2])) {
      if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
      else { start = Math.max(0, f.size - Number(range[2])); }
      if (start > end || start >= f.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${f.size}` } });
      status = 206;
    }
    const sql = this.sql;
    let i = Math.floor(start / CHUNK);
    const last = Math.floor(end / CHUNK);
    const body = new ReadableStream({
      pull(c) {
        if (i > last) return c.close();
        const row = sql.exec('SELECT data FROM chunks WHERE name = ? AND i = ?', name, i).toArray()[0];
        if (!row) return c.close();
        let part = new Uint8Array(row.data);
        const from = i === Math.floor(start / CHUNK) ? start - i * CHUNK : 0;
        const to = i === last ? end - i * CHUNK + 1 : part.length;
        part = part.subarray(from, to);
        i++;
        c.enqueue(part);
      },
    });
    const headers = { 'Content-Type': f.type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${f.size}`;
    return new Response(body, { status, headers });
  }
}

export const shardOf = (env, name) => {
  const ns = env.MEDIA;
  const id = (env.EU === 'off' ? ns : ns.jurisdiction('eu')).idFromName('media-' + (parseInt(name.slice(0, 2), 16) % SHARDS));
  return ns.get(id);
};
const randomName = (ext) => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('') + '.' + ext;

export async function store(env, bytes, ext) {
  const name = randomName(ext);
  const r = await shardOf(env, name).fetch(`https://media/put?name=${name}&type=${encodeURIComponent(TYPES[ext])}`, { method: 'PUT', body: bytes });
  if (!r.ok) throw new Error('store failed');
  return name;
}
export function remove(env, ...names) {
  return Promise.all(names.filter((n) => n && NAME_RE.test(n)).map((n) => shardOf(env, n).fetch(`https://media/del?name=${n}`, { method: 'DELETE' }).catch(() => {})));
}
export const serve = (env, name, request) => shardOf(env, name).fetch(`https://media/get?name=${name}`, { headers: request.headers.get('range') ? { range: request.headers.get('range') } : {} });

// ---------- file checks (no ffmpeg on Cloudflare: the browser already did the heavy work) ----------
// JPEG: read width/height and drop metadata segments (EXIF with GPS etc.).
export function cleanJpeg(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('not a jpeg');
  const out = [b.subarray(0, 2)];
  let i = 2, width = 0, height = 0;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new Error('bad jpeg');
    const marker = b[i + 1];
    if (marker === 0xda) { out.push(b.subarray(i)); break; } // start of scan: rest is image data
    const len = (b[i + 2] << 8) | b[i + 3];
    const seg = b.subarray(i, i + 2 + len);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { height = (b[i + 5] << 8) | b[i + 6]; width = (b[i + 7] << 8) | b[i + 8]; }
    const isMeta = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe; // APP1-APP15 and comments
    if (!isMeta) out.push(seg);
    i += 2 + len;
  }
  if (!width || !height) throw new Error('no size');
  const total = out.reduce((n, p) => n + p.length, 0);
  const clean = new Uint8Array(total); let o = 0;
  for (const p of out) { clean.set(p, o); o += p.length; }
  return { bytes: clean, width, height };
}
export function videoExt(buf) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'mp4'; // "ftyp" (mp4/mov)
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return null;
}
export function audioExt(buf, type) {
  const b = new Uint8Array(buf.slice(0, 12));
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'm4a';
  if ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67) return 'ogg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return 'wav';
  if (b[0] === 0x1a && b[1] === 0x45) return 'webm';
  return /mpeg/.test(type) ? 'mp3' : null;
}

// MP4/MOV: hide metadata boxes (location, camera, creation tool) by renaming them to "free".
// The file layout stays exactly the same, so the video still plays everywhere.
export function stripMp4Meta(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const type = (o) => String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
  const boxes = (start, end, fn) => {
    let o = start;
    while (o + 8 <= end) {
      let size = dv.getUint32(o), head = 8;
      if (size === 1) { if (o + 16 > end) break; size = Number(dv.getBigUint64(o + 8)); head = 16; }
      else if (size === 0) size = end - o;
      if (size < head || o + size > end) break;
      fn(o, size, head, type(o));
      o += size;
    }
  };
  const free = (o) => { b[o + 4] = 0x66; b[o + 5] = 0x72; b[o + 6] = 0x65; b[o + 7] = 0x65; };
  boxes(0, b.length, (o, size, head, t) => {
    if (t !== 'moov') return;
    boxes(o + head, o + size, (o2, s2, h2, t2) => {
      if (t2 === 'udta' || t2 === 'meta') free(o2);
      if (t2 === 'trak') boxes(o2 + h2, o2 + s2, (o3, s3, h3, t3) => { if (t3 === 'udta' || t3 === 'meta') free(o3); });
    });
  });
  return b;
}

// ---------- encryption for verification files (AES-256-GCM; the key never leaves the Kring object) ----------
const b2h = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const h2b = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
export async function sealKey(hex) { return crypto.subtle.importKey('raw', h2b(hex), 'AES-GCM', false, ['encrypt', 'decrypt']); }
export async function encryptStore(env, key, bytes, type) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const head = new TextEncoder().encode(type.padEnd(32, ' ').slice(0, 32));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(12 + 32 + ct.length); out.set(iv, 0); out.set(head, 12); out.set(ct, 44);
  return store(env, out, 'bin');
}
export async function loadDecrypted(env, key, name) {
  const r = await shardOf(env, name).fetch(`https://media/get?name=${name}`);
  if (!r.ok) return null;
  const b = new Uint8Array(await r.arrayBuffer());
  const type = new TextDecoder().decode(b.slice(12, 44)).trim();
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(44));
  return { type, bytes: new Uint8Array(plain) };
}
export const randomKeyHex = () => b2h(crypto.getRandomValues(new Uint8Array(32)));
