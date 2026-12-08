// Kring on Cloudflare: this Worker receives every request.
//  - /api/* and /ad/*  → the Kring Durable Object (database, stored in the EU jurisdiction)
//  - /media/*          → permission check, then streamed from a media Durable Object (also EU)
//  - everything else   → the app's static files (public/)
import { Kring } from './kring.js';
import { MediaStore, NAME_RE, serve } from './media.js';
export { Kring, MediaStore };

const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; frame-src https://open.spotify.com https://w.soundcloud.com https://www.youtube-nocookie.com https://widget.deezer.com; img-src 'self' data: blob: https://i.scdn.co https://i1.sndcdn.com https://i.ytimg.com https://cdn-images.dzcdn.net https://e-cdns-images.dzcdn.net https://image-cdn-ak.spotifycdn.com https://image-cdn-fa.spotifycdn.com; media-src 'self' blob: https://*.dzcdn.net; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(self), microphone=(), camera=(self), encrypted-media=(self "https://open.spotify.com"), autoplay=(self "https://open.spotify.com")',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
};
const withSecurity = (r) => {
  const out = new Response(r.body, r);
  for (const [k, v] of Object.entries(SECURITY)) if (!(k === 'Content-Security-Policy' && (out.headers.get(k) || '').includes('sandbox'))) out.headers.set(k, v); // a stricter policy set by the route wins
  return out;
};
export const mainObject = (env) => {
  const ns = env.KRING;
  return ns.get((env.EU === 'off' ? ns : ns.jurisdiction('eu')).idFromName('main'));
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/media/')) {
      const name = url.pathname.slice(7);
      if (!NAME_RE.test(name)) return new Response('Not found', { status: 404 });
      const ok = await mainObject(env).mediaAllowed(request.headers.get('cookie') || '', name);
      if (!ok) return new Response('Not found', { status: 404 });
      const r = await serve(env, name, request);
      const out = new Response(r.body, r);
      // Only the visitor's own browser may cache it; nothing is cached on servers outside the EU.
      out.headers.set('Cache-Control', 'private, max-age=604800, immutable');
      out.headers.set('X-Content-Type-Options', 'nosniff');
      return out;
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ad/')) {
      if (url.protocol === 'http:' && !/^(localhost|127\.)/.test(url.hostname)) return Response.redirect(url.href.replace('http:', 'https:'), 301);
      // Rough location (country + region) from Cloudflare, only used for statistics when the visitor allowed them.
      const fwd = new Request(request);
      fwd.headers.set('x-geo-country', String(request.cf?.country || '').toLowerCase());
      fwd.headers.set('x-geo-region', String(request.cf?.region || '').slice(0, 60));
      return withSecurity(await mainObject(env).fetch(fwd));
    }
    return withSecurity(await env.ASSETS.fetch(request));
  },
  async scheduled(event, env, ctx) {
    // The Durable Object runs its own hourly alarm; this daily ping just makes sure it is awake.
    ctx.waitUntil(mainObject(env).fetch('https://kring.internal/api/config').catch(() => {}));
  },
};
