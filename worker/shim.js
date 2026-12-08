// A tiny Express-like layer, so the Kring routes run inside a Cloudflare Durable Object unchanged.
function compile(path, exact) {
  const keys = [];
  const src = path.replace(/\/+$/, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp('^' + src + (exact ? '/?$' : '(?=/|$)')), keys };
}

export class Router {
  constructor() { this.layers = []; }
  use(...args) {
    const prefix = typeof args[0] === 'string' ? args.shift() : '';
    for (const h of args) {
      if (h instanceof Router) for (const l of h.layers) this.layers.push({ ...l, path: prefix + l.path, m: compile(prefix + l.path, !!l.method) });
      else this.layers.push({ method: null, path: prefix, m: compile(prefix, false), handlers: [h] });
    }
    return this;
  }
  route(method, path, handlers) { this.layers.push({ method, path, m: compile(path, true), handlers }); return this; }
  get(p, ...h) { return this.route('GET', p, h); }
  post(p, ...h) { return this.route('POST', p, h); }
  put(p, ...h) { return this.route('PUT', p, h); }
  patch(p, ...h) { return this.route('PATCH', p, h); }
  delete(p, ...h) { return this.route('DELETE', p, h); }

  async handle(request) {
    const url = new URL(request.url);
    const res = new Res();
    const headers = {};
    for (const [k, v] of request.headers) headers[k.toLowerCase()] = v;
    const req = {
      raw: request, method: request.method, url: url.pathname + url.search, path: url.pathname, baseUrl: '',
      query: Object.fromEntries(url.searchParams), params: {}, headers, body: {},
      protocol: url.protocol.replace(':', ''), secure: url.protocol === 'https:' || headers['x-forwarded-proto'] === 'https',
      ip: headers['cf-connecting-ip'] || headers['x-real-ip'] || '0.0.0.0',
      get: (n) => headers[String(n).toLowerCase()],
    };
    const ct = headers['content-type'] || '';
    if (/application\/json/.test(ct) && request.method !== 'GET') {
      const text = await request.text();
      if (text.length > 200 * 1024) return new Response(JSON.stringify({ error: 'too_big' }), { status: 413 });
      try { req.body = text ? JSON.parse(text) : {}; } catch { return new Response(JSON.stringify({ error: 'bad_json' }), { status: 400 }); }
    }
    try {
      for (const l of this.layers) {
        if (l.method && l.method !== req.method) continue;
        const mm = l.m.re.exec(req.path);
        if (!mm) continue;
        req.params = {};
        l.m.keys.forEach((k, i) => { req.params[k] = decodeURIComponent(mm[i + 1]); });
        let go = true;
        for (const h of l.handlers) {
          let called = false;
          await h(req, res, () => { called = true; });
          if (!called || res.done) { go = false; break; }
        }
        if (!go || res.done) break;
      }
    } catch (e) {
      console.error('route error', req.method, req.path, e && e.stack);
      if (!res.done) res.status(500).json({ error: 'server_error' });
    }
    if (!res.done) res.status(404).json({ error: 'not_found' });
    return res.toResponse();
  }
}

class Res {
  constructor() { this.statusCode = 200; this.headers = new Headers(); this.body = null; this.done = false; }
  status(c) { this.statusCode = c; return this; }
  set(k, v) {
    if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) this.set(a, b); return this; }
    if (k.toLowerCase() === 'set-cookie') this.headers.append('Set-Cookie', v); else this.headers.set(k, v);
    return this;
  }
  json(o) { this.headers.set('Content-Type', 'application/json; charset=utf-8'); this.body = JSON.stringify(o); this.done = true; return this; }
  send(b) { this.body = b; this.done = true; return this; }
  sendStatus(c) { this.statusCode = c; this.body = ''; this.done = true; return this; }
  redirect(u) { this.statusCode = 302; this.headers.set('Location', u); this.body = null; this.done = true; return this; }
  stream(response) { this.response = response; this.done = true; return this; }
  toResponse() {
    if (this.response) return this.response;
    this.headers.set('Cache-Control', this.headers.get('Cache-Control') || 'no-store');
    return new Response(this.body, { status: this.statusCode, headers: this.headers });
  }
}

// multer replacement: reads multipart forms into req.body (text fields) and req.files (File objects).
export const upload = ({ maxMb = 60, accept = /^(image|video)\// } = {}) => async (req, res, next) => {
  const len = Number(req.get('content-length') || 0);
  if (len > maxMb * 1024 * 1024 + 2e6) return res.status(400).json({ error: 'file_too_big' });
  let fd;
  try { fd = await req.raw.formData(); } catch { return res.status(400).json({ error: 'upload_failed' }); }
  req.body = {}; req.files = {};
  for (const [k, v] of fd) {
    if (typeof v === 'string') req.body[k] = v;
    else {
      if (v.size > maxMb * 1024 * 1024) return res.status(400).json({ error: 'file_too_big' });
      (req.files[k] = req.files[k] || []).push(v);
    }
  }
  const f = req.files.file?.[0];
  req.file = f && accept.test(f.type || '') ? f : null;
  next();
};
