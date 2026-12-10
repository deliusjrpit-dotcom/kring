/* Kring web app – vanilla JS, no trackers, no external services. */
'use strict';
(() => {
// ---------------------------------------------------------------- basics
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (id, cls = 'i') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
const S = { me: null, config: null, badges: {}, muted: true, storyMuted: (() => { try { return localStorage.getItem('kring-story-muted') === '1'; } catch { return false; } })(), lang: 'en', countries: [], cleanup: null, route: '' };
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

// ---------------------------------------------------------------- i18n
const I18N = window.KRING_I18N;
const LANG_NAMES = { en: 'English', nl: 'Nederlands', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', pt: 'Português', pl: 'Polski', tr: 'Türkçe', ar: 'العربية', uk: 'Українська', id: 'Bahasa Indonesia' };
function pickLang() {
  const saved = LS.get('kring-lang', null);
  if (saved && I18N[saved]) return saved;
  for (const l of navigator.languages || [navigator.language || 'en']) { const s = String(l).slice(0, 2).toLowerCase(); if (I18N[s]) return s; }
  return 'en';
}
function setLang(l) {
  S.lang = I18N[l] ? l : 'en';
  LS.set('kring-lang', S.lang);
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
}
function t(key, vars) {
  let s = (I18N[S.lang] && I18N[S.lang][key]) ?? I18N.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}
const I18N_HAS = (k) => !!(I18N.en[k] || I18N[S.lang]?.[k]);
const nf = (n) => { try { return new Intl.NumberFormat(S.lang, { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch { return String(n); } };
function ago(ts) {
  const d = (Date.now() - ts) / 1000;
  try {
    const rtf = new Intl.RelativeTimeFormat(S.lang, { numeric: 'auto', style: 'short' });
    if (d < 60) return t('just_now');
    if (d < 3600) return rtf.format(-Math.floor(d / 60), 'minute');
    if (d < 86400) return rtf.format(-Math.floor(d / 3600), 'hour');
    if (d < 604800) return rtf.format(-Math.floor(d / 86400), 'day');
  } catch {}
  return dateStr(ts);
}
const dateStr = (ts, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => { try { return new Date(ts).toLocaleDateString(S.lang, opts); } catch { return new Date(ts).toDateString(); } };
function countryName(code) {
  try { return new Intl.DisplayNames([S.lang], { type: 'region' }).of(code.toUpperCase()); } catch { return S.countries.find((c) => c.code === code)?.name || code.toUpperCase(); }
}
const flag = (code, w = 22) => `<img src="/flags/${esc(code)}.svg" alt="" width="${w}" height="${Math.round(w * 0.75)}" style="border-radius:3px;object-fit:cover;display:inline-block;vertical-align:-3px" loading="lazy">`;

// ---------------------------------------------------------------- theme
function applyTheme() {
  const pref = LS.get('kring-theme', 'system');
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

// ---------------------------------------------------------------- api
async function api(path, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: { 'x-kring': '1' }, credentials: 'same-origin' };
  if (form) opts.body = form;
  else if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(path, opts); } catch { throw new ApiError('offline'); }
  let j = null; try { j = await r.json(); } catch {}
  if (!r.ok) {
    if (j?.error === 'banned' || (r.status === 401 && S.me)) { refreshMe().then(render); }
    throw new ApiError(j?.error || 'error', r.status);
  }
  return j;
}
class ApiError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }
const errText = (e) => { const k = 'err_' + (e?.code || e?.message || 'error'); return (I18N[S.lang] && I18N[S.lang][k]) || I18N.en[k] || I18N[S.lang]?.err_error || I18N.en.err_error; };
function upload(path, form, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', path); x.setRequestHeader('x-kring', '1');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(j) : reject(new ApiError(j?.error || 'error', x.status)); };
    x.onerror = () => reject(new ApiError('offline'));
    x.send(form);
  });
}

// ---------------------------------------------------------------- ui helpers
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 3200);
}
function openSheet(html, { onClose } = {}) {
  $('#sheet-body').innerHTML = html; $('#sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  S.sheetClose = onClose;
  setTimeout(() => $('#sheet-body [autofocus]')?.focus(), 50);
  return $('#sheet-body');
}
function closeSheet() {
  if ($('#sheet').hidden) return;
  $('#sheet').hidden = true; $('#sheet-body').innerHTML = ''; document.body.style.overflow = '';
  const f = S.sheetClose; S.sheetClose = null; f && f();
}
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
function confirmSheet(title, text, okLabel, danger = true) {
  return new Promise((res) => {
    const b = openSheet(`<h3>${esc(title)}</h3><div class="body"><p class="center muted" style="margin-top:0">${esc(text)}</p>
      <button class="btn ${danger ? 'danger' : 'primary'} block" data-ok>${esc(okLabel)}</button><div style="height:8px"></div><button class="btn block" data-no>${t('cancel')}</button></div>`, { onClose: () => res(false) });
    b.querySelector('[data-ok]').onclick = () => { S.sheetClose = null; closeSheet(); res(true); };
    b.querySelector('[data-no]').onclick = () => closeSheet();
  });
}
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function av(u, size = 32) {
  if (!u) return `<span class="av" style="width:${size}px;height:${size}px"></span>`;
  const st = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;background:hsl(${hue(u.username)} 60% 52%)`;
  return u.avatar ? `<span class="av" style="${st}"><img src="${esc(u.avatar)}" alt="" loading="lazy"></span>` : `<span class="av" style="${st}">${esc((u.displayName || u.username || '?')[0].toUpperCase())}</span>`;
}
// Free-to-use videos come as WebM (VP9) plus an MPEG-4 copy for browsers that can't play WebM (older iPhones).
const CAN_WEBM = (() => { try { return document.createElement('video').canPlayType('video/webm; codecs="vp9"') !== ''; } catch { return true; } })();
const vsrc = (p) => (p.mediaAlt && !CAN_WEBM ? p.mediaAlt : p.media);
const creditLine = (p) => (p.credit ? `<small class="credit">🎥 ${esc(p.credit)}</small>` : '');
function nameTag(u, { display = false } = {}) {
  if (!u) return '';
  return `<span class="name"><b>${esc(display ? u.displayName : u.username)}</b>${u.verified ? `<svg aria-label="${t('verified')}"><use href="#i-badge"/></svg>` : ''}${u.plus ? '<span class="plus-tag">K+</span>' : ''}${u.ai ? `<span class="ai-tag" title="${t('ai_account')}">AI</span>` : ''}${u.label ? `<span class="acc-tag ${u.label}" title="${t('label_' + u.label + '_long')}">${t('label_' + u.label)}</span>` : ''}</span>`;
}
function richText(s) {
  return esc(s)
    .replace(/(^|[\s(])@([a-z0-9._]{3,30})/gi, (m, p, u) => `${p}<a href="#/u/${u.toLowerCase()}">@${u}</a>`)
    .replace(/(^|[\s(])#([\p{L}\p{N}_]{2,40})/gu, (m, p, tg) => `${p}<a class="htag" href="#/tag/${encodeURIComponent(tg.toLowerCase())}">#${tg}</a>`)
    .replace(/(^|\s)(https:\/\/[^\s<]{4,200})/g, (m, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener nofollow ugc">${u.replace(/^https:\/\//, '').slice(0, 40)}</a>`);
}
const go = (h) => { location.hash = h; };
const empty = (icon, title, text, extra = '') => `<div class="empty"><div class="em-ic">${ic(icon)}</div><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${extra}</div>`;
function topbar(title, { back = true, right = '', switcher = false } = {}) {
  const h = switcher ? `<h1><button class="acc-switch" data-accounts>${esc(title)} <span class="caret">▾</span></button></h1>` : `<h1>${esc(title)}</h1>`;
  return `<header class="topbar">${back ? `<button class="ib" data-a="back" aria-label="${t('back')}">${ic('i-back')}</button>` : ''}${h}${right}</header>`;
}

// ---------------------------------------------------------------- state
async function refreshMe() {
  try { S.me = (await api('/api/me')).user; } catch { S.me = null; }
  if (S.me?.lang && S.me.lang !== S.lang && !LS.get('kring-lang-local', false)) setLang(S.me.lang);
  return S.me;
}
async function refreshBadges() {
  if (!S.me || S.me.banned) return;
  try { S.badges = await api('/api/badges'); } catch { return; }
  const n = S.badges;
  for (const [sel, v] of [['[data-badge=notif]', n.notifications + n.requests], ['[data-badge=msg]', n.messages], ['[data-badge=hq]', n.admin]]) {
    $$(sel).forEach((el) => { el.hidden = !v; el.textContent = v > 99 ? '99+' : v; });
  }
}
setInterval(refreshBadges, 30000);

// ---------------------------------------------------------------- shell
function shell(view, opts = {}) {
  const r = S.route;
  const on = (p) => (r === p || (p !== '/' && r.startsWith(p)) ? 'on' : '');
  const me = S.me;
  $('#app').innerHTML = `
  <div class="shell authed ${opts.reels ? 'reels-mode' : ''}">
    <nav class="nav" aria-label="${t('nav')}">
      <a class="side-brand wordmark" href="#/" aria-label="Kring"><svg><use href="#logo"/></svg>kring</a>
      <a href="#/" class="${r === '/' ? 'on' : ''}" aria-label="${t('home')}">${ic(r === '/' ? 'i-home-f' : 'i-home')}<span class="lbl">${t('home')}</span></a>
      <a href="#/explore" class="${on('/explore')}" aria-label="${t('explore')}">${ic('i-search')}<span class="lbl">${t('explore')}</span></a>
      <a href="#/create" class="create ${on('/create')}" data-quickpick aria-label="${t('create')}"><span>${ic('i-plus')}</span><span class="lbl">${t('create')}</span></a>
      <a href="#/spins" class="${on('/spins')}" aria-label="${t('reels')}">${ic('i-reels')}<span class="lbl">${t('reels')}</span></a>
      <a href="#/notifications" class="desk-only ${on('/notifications')}">${ic('i-heart')}<span class="lbl">${t('notifications')}</span><span class="dot" data-badge="notif" hidden></span></a>
      <a href="#/messages" class="desk-only ${on('/messages')}">${ic('i-send')}<span class="lbl">${t('messages')}</span><span class="dot" data-badge="msg" hidden></span></a>
      ${me.role !== 'user' ? `<a href="#/hq" class="desk-only ${on('/hq')}">${ic('i-hq')}<span class="lbl">Kring HQ</span><span class="dot" data-badge="hq" hidden></span></a>` : ''}
      <a href="#/u/${esc(me.username)}" data-longpress-acc class="${r === '/u/' + me.username ? 'on' : ''}" aria-label="${t('profile')}"><span class="me-av">${av(me, 28)}</span><span class="lbl">${t('profile')}</span></a>
      <a href="#/settings" class="desk-only ${on('/settings')}">${ic('i-settings')}<span class="lbl">${t('settings')}</span></a>
    </nav>
    <main class="main ${opts.wide ? 'wide' : ''}" id="view">${view}</main>
  </div>`;
  refreshBadges();
  return $('#view');
}

// ---------------------------------------------------------------- router
const routes = [];
const route = (re, fn, opts = {}) => routes.push({ re, fn, opts });
// Statistics: only sent when the visitor allowed statistics cookies.
let pageT = { page: null, at: 0 };
function trackPage(next) {
  const c = LS.get('kring-consent', null);
  if (pageT.page && c && c.analytics) {
    let vid = LS.get('kring-vid', null); if (!vid) { vid = Math.random().toString(36).slice(2, 12); LS.set('kring-vid', vid); }
    fetch('/api/stats', { method: 'POST', keepalive: true, headers: { 'x-kring': '1', 'content-type': 'application/json' }, body: JSON.stringify({ consent: true, page: pageT.page, ms: Date.now() - pageT.at, lang: S.lang, vid }) }).catch(() => {});
  }
  pageT = { page: next, at: Date.now() };
}
addEventListener('pagehide', () => trackPage(null));
async function render() {
  if (S.cleanup) { try { S.cleanup(); } catch {} S.cleanup = null; }
  trackPage((location.hash.slice(1) || '/').split('?')[0]);
  closeSheet(); closeViewer();
  const hash = decodeURIComponent(location.hash.slice(1) || '/');
  const [path, qs] = hash.split('?');
  S.route = path; S.query = new URLSearchParams(qs || '');
  document.body.style.overflow = '';
  if (!S.me) {
    if (path.startsWith('/legal/')) return legalView(path.split('/')[2], true);
    if (path.startsWith('/reset/')) return resetView(path.split('/')[2]);
    if (path.startsWith('/confirm/')) return confirmView(path.split('/')[2]);
    if (path.startsWith('/mastodon/')) return mastodonFinish(path.split('/')[2]);
    return authView(path === '/signup' ? 'signup' : 'login');
  }
  if (path.startsWith('/confirm/')) return confirmView(path.split('/')[2]);
  if (S.query.get('add') && (path === '/login' || path === '/signup')) return authView(path === '/signup' ? 'signup' : 'login', true);
  if (S.me.banned) return bannedView();
  for (const r of routes) {
    const m = path.match(r.re);
    if (m) {
      if (r.opts.mod && S.me.role === 'user') break;
      const res = await r.fn(...m.slice(1));
      if (typeof res === 'function') S.cleanup = res;
      return;
    }
  }
  go('/');
}
window.addEventListener('hashchange', render);

// The + button opens the photo gallery straight away (the tap itself opens the picker).
const quickInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*,video/*', hidden: true });
document.body.appendChild(quickInput);
quickInput.onchange = () => { const f = quickInput.files[0]; quickInput.value = ''; if (f) { S.pendingFile = f; if (location.hash === '#/create') render(); else go('/create'); } };
document.addEventListener('click', (e) => {
  const q = e.target.closest('[data-quickpick]'); if (!q || !S.me) return;
  e.preventDefault(); e.stopPropagation(); quickInput.click();
}, true);
// ---------------------------------------------------------------- global clicks
let lastTap = { k: null, t: 0 };
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a, id = Number(el.dataset.id);
  switch (a) {
    case 'back': history.length > 1 ? history.back() : go('/'); break;
    case 'close-sheet': closeSheet(); break;
    case 'user': closeSheet(); go('/u/' + el.dataset.u); break;
    case 'like': toggleLike(id, el); break;
    case 'save': toggleSave(id, el); break;
    case 'repost': toggleRepost(id, el); break;
    case 'comments': openComments(id); break;
    case 'share': sharePost(id); break;
    case 'postmenu': postMenu(id, el); break;
    case 'open-post': closeSheet(); go('/p/' + id); break;
    case 'open-reel': go('/spins?start=' + id); break;
    case 'media': {
      const now = Date.now(), k = 'm' + id;
      if (lastTap.k === k && now - lastTap.t < 320) { lastTap = { k: null, t: 0 }; heartPop(el); likeOnly(id); }
      else { lastTap = { k, t: now }; const v = el.querySelector('video'); if (v) setTimeout(() => { if (lastTap.k === k) { S.muted = !S.muted; try { localStorage.setItem('kring-muted', S.muted ? '1' : '0'); } catch {} feedAudio.muted = S.muted; if (!S.muted && S.audioPost) feedAudio.play().catch(() => {}); $$('video[data-feed]').forEach((x) => { x.muted = S.muted; }); $$('.snd use').forEach((u) => u.setAttribute('href', S.muted ? '#i-mute' : '#i-sound')); } }, 330); }
      break;
    }
    case 'moments': openMoments(Number(el.dataset.uid)); break;
    case 'music': try { openMusic(JSON.parse(el.dataset.m)); } catch {} break;
    case 'follow': follow(Number(el.dataset.uid), el); break;
    case 'cap-more': el.closest('.cap')?.classList.add('open'); el.remove(); break;
    case 'reload': location.reload(); break;
    case 'theme': LS.set('kring-theme', el.dataset.v); applyTheme(); render(); break;
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeSheet(); closeViewer(); } });

// ---------------------------------------------------------------- posts
const musicChip = (m, cls = '') => m ? `<button class="music-chip ${cls}" data-a="music" data-m="${esc(JSON.stringify(m))}">${ic('i-music')}<span>${esc(m.title)}${m.artist ? ' · ' + esc(m.artist) : ''}</span></button>` : '';
// Official embed players for Spotify, SoundCloud and YouTube Music (privacy-enhanced youtube-nocookie).
function musicEmbed(m, mini = false) {
  if (m.type === 'spotify') return `<iframe class="spotify ${mini ? 'mini' : ''}" src="https://open.spotify.com/embed/track/${esc(m.id)}?utm_source=kring${mini ? '&theme=0' : ''}" height="${mini ? 80 : 152}" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" title="Spotify"></iframe>`;
  if (m.type === 'soundcloud') return `<iframe class="spotify ${mini ? 'mini' : ''}" src="https://w.soundcloud.com/player/?url=${encodeURIComponent(m.url)}&color=%23ff2e63&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false" height="${mini ? 80 : 120}" allow="autoplay" loading="lazy" title="SoundCloud"></iframe>`;
  if (m.type === 'youtube') return `<iframe class="yt ${mini ? 'mini' : ''}" src="https://www.youtube-nocookie.com/embed/${esc(m.id)}?rel=0&modestbranding=1" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy" title="YouTube"></iframe>`;
  return '';
}
function openMusic(m) {
  if (!m) return;
  if (m.url && m.type !== 'sound' && m.type !== 'deezer' && S.chipAudio && !S.chipAudio.paused && S.chipAudio.dataset.src === m.url) { S.chipAudio.pause(); }
  if (m.type === 'soundcloud' || m.type === 'youtube') { openSheet(`<h3>${ic('i-music')} ${esc(m.title)}</h3><div class="body">${musicEmbed(m)}<p class="muted small center">${t(m.type === 'youtube' ? 'yt_note' : 'sc_note')}</p></div>`); return; }
  if (m.type === 'spotify') {
    openSheet(`<h3>${ic('i-music')} ${esc(m.title)}</h3><div class="body"><iframe class="spotify" src="https://open.spotify.com/embed/track/${esc(m.id)}?utm_source=kring" height="152" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" title="Spotify"></iframe>
      <p class="muted small center">${t('spotify_note')}</p></div>`);
  } else if (m.url) {
    const a = S.chipAudio || (S.chipAudio = new Audio());
    if (m.url && a.dataset.src === m.url && !a.paused) { a.pause(); return; }
    if (m.url) { a.src = m.url; a.dataset.src = m.url; a.play().catch(() => {}); }
    toast(`♫ ${m.title}${m.artist ? ' · ' + m.artist : ''}`);
  }
}
// "Reposted by" with the profile photos of friends who reposted it.
function repostLine(p) {
  const fr = (p.repostFriends && p.repostFriends.length ? p.repostFriends : p.repostedBy ? [p.repostedBy] : []);
  if (!fr.length) return '';
  const names = fr.map((u) => (u.id === S.me.id ? t('you') : u.username));
  const more = Math.max(0, (p.reposts || fr.length) - fr.length);
  const txt = more ? t('reposted_by_more', { u: esc(names[0]), n: nf(more + fr.length - 1) }) : fr.length > 1 ? t('reposted_by_two', { u: esc(names[0]), v: esc(names[1]) }) : t('reposted_by_one', { u: esc(names[0]) });
  return `<a class="repost-by" href="#/u/${esc(fr[0].username)}">${ic('i-repeat')}<span class="stack">${fr.map((u) => av(u, 20)).join('')}</span><span>${txt}</span></a>`;
}
function postCard(p) {
  const u = p.user;
  const meta = [p.country ? `${flag(p.country, 16)} ${esc(countryName(p.country))}` : '', p.audience !== 'public' ? `${ic(p.audience === 'followers' ? 'i-users' : p.audience === 'album' ? 'i-album' : 'i-ring')} ${esc(p.audience === 'circle' && p.circle ? p.circle : p.audience === 'album' && p.album ? p.album.title : t('aud_' + p.audience))}` : ''].filter(Boolean).join(' · ');
  return `<article class="post" data-post="${p.id}" ${p.music?.url && !p.locked && !p.isVideo ? `data-audio="${esc(p.music.url)}"` : ''}>
    ${repostLine(p)}
    <div class="post-h">
      <a href="#/u/${esc(u.username)}">${av(u, 36)}</a>
      <div class="meta"><a href="#/u/${esc(u.username)}">${nameTag(u)}</a>${p.suggested ? `<small>${t('suggested')}</small>` : ''}${meta ? `<small>${meta}</small>` : ''}${p.music && !p.locked ? musicChip(p.music, 'sm') : ''}${p.aiGenerated && !u.ai ? `<small class="ai-made" title="${t(p.aiDetected ? 'ai_detected_long' : 'made_with_ai')}">${ic('i-bot')} ${t(p.aiDetected ? 'ai_detected' : 'made_with_ai')}</small>` : ''}${p.political ? `<small class="pol-tag">${ic('i-flag')} ${t('political_post')}</small>` : ''}</div>
      <button class="ib" data-a="postmenu" data-id="${p.id}" aria-label="${t('options')}">${ic('i-dots')}</button>
    </div>
    ${mediaBlock(p)}
    ${p.locked ? '' : `<div class="acts">
      <button class="ib ${p.liked ? 'on' : ''}" data-a="like" data-id="${p.id}" aria-label="${t('like')}" aria-pressed="${p.liked}">${ic(p.liked ? 'i-heart-f' : 'i-heart')}</button>
      <button class="ib" data-a="comments" data-id="${p.id}" aria-label="${t('comments')}">${ic('i-chat')}</button>
      ${p.canRepost || p.reposted ? `<button class="ib repost ${p.reposted ? 'on' : ''}" data-a="repost" data-id="${p.id}" aria-label="${t('repost')}" aria-pressed="${!!p.reposted}">${ic('i-repeat')}${p.reposts ? `<span class="n">${nf(p.reposts)}</span>` : '<span class="n"></span>'}</button>` : ''}
      <button class="ib" data-a="share" data-id="${p.id}" aria-label="${t('share')}">${ic('i-send')}</button>
      <span class="grow"></span>
      <button class="ib ${p.saved ? 'on' : ''}" data-a="save" data-id="${p.id}" aria-label="${t('save')}">${ic(p.saved ? 'i-save-f' : 'i-save')}</button>
    </div>`}
    <div class="post-t">
      ${p.likes ? `<div class="likes" data-likes="${p.id}">${t(p.likes === 1 ? 'likes_one' : 'likes_n', { n: nf(p.likes) })}</div>` : `<div class="likes" data-likes="${p.id}" hidden></div>`}
      ${p.caption ? `<div class="cap"><a href="#/u/${esc(u.username)}"><b>${esc(u.username)}</b></a> ${richText(p.caption)}</div>${trBtn(p.caption)}` : ''}${creditLine(p)}
      ${p.tags?.length ? `<div class="tagline">${ic('i-at')} ${t('with_people')} ${p.tags.map((x) => `<a href="#/u/${esc(x.username)}">${esc(x.username)}</a>`).join(', ')}</div>` : ''}
      ${p.comments ? `<button class="more-link" data-a="comments" data-id="${p.id}">${t(p.comments === 1 ? 'view_comment' : 'view_comments', { n: nf(p.comments) })}</button>` : ''}
      <div class="time">${esc(ago(p.createdAt))}${p.status !== 'ready' ? ' · ' + esc(t('status_' + p.status)) : ''}</div>
    </div>
  </article>`;
}
function mediaBlock(p, { reelBtn = true } = {}) {
  if (p.locked) return `<div class="locked">${ic('i-capsule')}<b>${t('capsule_locked')}</b><span>${t('capsule_opens', { date: dateStr(p.unlockAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span><span class="chip" data-countdown="${p.unlockAt}" style="background:rgba(255,255,255,.2);color:#fff"></span></div>`;
  if (p.status === 'processing') return `<div class="locked" style="aspect-ratio:1">${ic('i-reels')}<b>${t('processing')}</b><span>${t('processing_text')}</span></div>`;
  if (p.status === 'failed') return `<div class="locked" style="aspect-ratio:1;background:var(--bg3);color:var(--ink)"><b>${t('status_failed')}</b></div>`;
  // Photos are shown whole, also tall ones (up to 9:16) – nothing is cut off.
  const ratio = p.width && p.height ? Math.max(p.isVideo ? 0.8 : 0.45, Math.min(1.91, p.width / p.height)) : 1;
  if (p.isVideo) {
    return `<div class="media" data-a="media" data-id="${p.id}" style="aspect-ratio:${Math.max(0.8, ratio)}">
      <video data-feed ${p.edit ? `data-edit='${esc(JSON.stringify(p.edit))}'` : ''} src="${esc(vsrc(p))}" poster="${esc(p.thumb || '')}" muted playsinline loop preload="none" style="height:100%;aspect-ratio:auto"></video>
      ${reelBtn ? `<button class="badge" data-a="open-reel" data-id="${p.id}" aria-label="${t('open_reels')}">${ic('i-reels')}</button>` : ''}
      <span class="snd">${ic(S.muted ? 'i-mute' : 'i-sound')}</span>${ic('i-heart-f', 'pop')}</div>`;
  }
  return `<div class="media" data-a="media" data-id="${p.id}" style="aspect-ratio:${ratio}"><img src="${esc(p.media)}" alt="${esc(p.caption.slice(0, 120) || t('photo'))}" loading="lazy" style="height:100%">${ic('i-heart-f', 'pop')}</div>`;
}
function adCard(a) {
  return `<article class="post">
    <div class="post-h"><span class="av" style="width:36px;height:36px;background:var(--grad)">${esc(a.advertiser[0] || 'A')}</span>
      <div class="meta"><span class="name"><b>${esc(a.advertiser)}</b></span><small class="ad-label">${t('sponsored')}</small></div>
      <button class="ib" data-a="ad-why" aria-label="${t('why_ad')}">${ic('i-dots')}</button></div>
    <div class="media" style="aspect-ratio:${a.width && a.height ? Math.max(0.8, Math.min(1.91, a.width / a.height)) : 1}">${a.isVideo ? `<video data-feed src="${esc(a.media)}" poster="${esc(a.thumb || '')}" muted playsinline loop preload="none" style="height:100%"></video>` : `<img src="${esc(a.media)}" alt="" loading="lazy" style="height:100%">`}</div>
    ${a.hasLink ? `<a class="ad-cta" href="/ad/${a.id}" target="_blank" rel="noopener sponsored">${esc(a.cta)} ${ic('i-back', 'i')}</a>` : ''}
    ${a.caption ? `<div class="post-t" style="padding-top:8px"><div class="cap"><b>${esc(a.advertiser)}</b> ${esc(a.caption)}</div></div>` : ''}
  </article>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-a=ad-why]')) openSheet(`<h3>${t('why_ad')}</h3><div class="body"><p class="muted">${t('why_ad_text')}</p><button class="btn block" data-a="close-sheet">${t('ok')}</button></div>`);
});
function heartPop(el) { const h = el.querySelector('.pop'); if (!h) return; h.classList.remove('go'); void h.offsetWidth; h.classList.add('go'); }
function updateLikeUI(id, liked, likes) {
  $$(`[data-a=like][data-id="${id}"]`).forEach((b) => {
    b.classList.toggle('on', liked); b.setAttribute('aria-pressed', liked);
    const u = b.querySelector('use'); if (u) u.setAttribute('href', liked ? '#i-heart-f' : '#i-heart');
    b.classList.remove('bump'); void b.offsetWidth; if (liked) b.classList.add('bump');
    const n = b.querySelector('span'); if (n) n.textContent = nf(likes);
  });
  $$(`[data-likes="${id}"]`).forEach((d) => { d.hidden = !likes; d.textContent = t(likes === 1 ? 'likes_one' : 'likes_n', { n: nf(likes) }); });
}
async function toggleLike(id, el) {
  const liked = !el.classList.contains('on');
  try { const r = await api(`/api/posts/${id}/like`, { method: liked ? 'POST' : 'DELETE' }); updateLikeUI(id, liked, r.likes); } catch (e) { toast(errText(e)); }
}
async function likeOnly(id) { try { const r = await api(`/api/posts/${id}/like`, { method: 'POST' }); updateLikeUI(id, true, r.likes); } catch (e) { toast(errText(e)); } }
async function toggleSave(id, el) {
  const on = !el.classList.contains('on');
  try {
    await api(`/api/posts/${id}/save`, { method: on ? 'POST' : 'DELETE' });
    el.classList.toggle('on', on); el.querySelector('use')?.setAttribute('href', on ? '#i-save-f' : '#i-save');
    toast(on ? t('saved_toast') : t('unsaved_toast'));
  } catch (e) { toast(errText(e)); }
}
// Share: send to friends in Kring, put it on your story, or share the link elsewhere.
async function sharePost(id) {
  track('share', { postId: id });
  const url = location.origin + '/#/p/' + id, picked = new Set();
  const b = openSheet(`<h3>${t('share')}</h3><div class="body">
    <input class="input" id="shq" placeholder="${t('search_people')}" autocapitalize="off" autocomplete="off">
    <div class="share-grid" id="shg"><div class="spin"></div></div>
    <div id="shsend" hidden><input class="input" id="sht" maxlength="500" placeholder="${t('share_msg_ph')}"><div style="height:8px"></div><button class="btn primary block" id="shgo">${t('send')}</button></div>
    <div class="share-actions"><button id="shstory">${ic('i-plus')}<span>${t('add_to_story')}</span></button><button id="shcopy">${ic('i-at')}<span>${t('copy_link')}</span></button>${navigator.share ? `<button id="shmore">${ic('i-send')}<span>${t('share_elsewhere')}</span></button>` : ''}</div></div>`);
  const load = async (q = '') => {
    const { users } = await api('/api/share-targets?q=' + encodeURIComponent(q)).catch(() => ({ users: [] }));
    b.querySelector('#shg').innerHTML = users.length ? users.map((u) => `<button class="share-u ${picked.has(u.id) ? 'on' : ''}" data-su="${u.id}">${av(u, 52)}<span>${esc(u.displayName || u.username)}</span></button>`).join('') : `<p class="small muted center">${t('share_nobody')}</p>`;
  };
  load(); let tm; b.querySelector('#shq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => load(e.target.value.trim()), 250); };
  b.querySelector('#shg').onclick = (e) => { const u = e.target.closest('[data-su]'); if (!u) return; const k = Number(u.dataset.su); picked.has(k) ? picked.delete(k) : picked.add(k); u.classList.toggle('on'); b.querySelector('#shsend').hidden = !picked.size; };
  b.querySelector('#shgo').onclick = async (e) => { e.target.disabled = true; try { const r = await api(`/api/posts/${id}/send`, { method: 'POST', body: { to: [...picked], text: b.querySelector('#sht').value } }); closeSheet(); toast(t('share_sent', { n: r.sent })); } catch (err) { toast(errText(err)); e.target.disabled = false; } };
  b.querySelector('#shstory').onclick = async () => { try { await api(`/api/posts/${id}/to-story`, { method: 'POST' }); closeSheet(); toast(t('added_to_story')); } catch (err) { toast(errText(err)); } };
  b.querySelector('#shcopy').onclick = async () => { try { await navigator.clipboard.writeText(url); toast(t('link_copied')); } catch { toast(url); } };
  b.querySelector('#shmore')?.addEventListener('click', async () => { try { await navigator.share({ title: 'Kring', url }); } catch {} });
}
async function follow(uid, el) {
  const state = el.dataset.state;
  try {
    const r = await api(`/api/users/${uid}/follow`, { method: state ? 'DELETE' : 'POST' });
    el.dataset.state = r.follow || '';
    el.textContent = r.follow === 'accepted' ? t('following') : r.follow === 'pending' ? t('requested') : t('follow');
    el.classList.toggle('blue', !r.follow);
    if (S.route.startsWith('/u/')) render();
  } catch (e) { toast(errText(e)); }
}
function followBtn(uid, state, cls = 'btn sm') {
  return `<button class="${cls} ${state ? '' : 'blue'}" data-a="follow" data-uid="${uid}" data-state="${state || ''}">${state === 'accepted' ? t('following') : state === 'pending' ? t('requested') : t('follow')}</button>`;
}
async function postMenu(id, el) {
  let p; try { p = (await api('/api/posts/' + id)).post; } catch (e) { return toast(errText(e)); }
  const mod = S.me.role !== 'user';
  const b = openSheet(`<div class="list">
    ${p.mine ? `<button class="menu-li" data-m="stats">${ic('i-grid')}${t('stats_post')}</button>` : ''}
    ${p.mine ? `<button class="menu-li red" data-m="delete">${ic('i-trash')}${t('delete_post')}</button>` : `
      <button class="menu-li red" data-m="report">${ic('i-shield')}${t('report')}</button>
      <button class="menu-li" data-m="user">${av(p.user, 24)}${t('view_profile')}</button>
      <button class="menu-li red" data-m="block">${t('block_user', { u: p.user.username })}</button>`}
    ${p.tags?.some((x) => x.id === S.me.id) ? `<button class="menu-li" data-m="untag">${ic('i-at')}${t('remove_my_tag')}</button>` : ''}
    <button class="menu-li" data-m="copy">${ic('i-share')}${t('copy_link')}</button>
    ${mod && !p.mine ? `<button class="menu-li red" data-m="moddelete">${ic('i-hq')}${t('mod_delete')}</button>` : ''}
    <button class="menu-li" data-a="close-sheet">${t('cancel')}</button></div>`);
  b.onclick = async (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
    if (m === 'copy') { closeSheet(); sharePost(id); }
    if (m === 'stats') { closeSheet(); postStats(id); }
    if (m === 'untag') { closeSheet(); await api(`/api/posts/${id}/tag`, { method: 'DELETE' }); toast(t('done')); render(); }
    if (m === 'user') { closeSheet(); go('/u/' + p.user.username); }
    if (m === 'report') reportSheet('post', id);
    if (m === 'block') { closeSheet(); blockUser(p.user); }
    if (m === 'delete' || m === 'moddelete') {
      if (!(await confirmSheet(t('delete_post'), t('delete_post_q'), t('delete')))) return;
      try { await api('/api/posts/' + id, { method: 'DELETE' }); toast(t('deleted')); $(`[data-post="${id}"]`)?.remove(); if (S.route.startsWith('/p/')) history.back(); } catch (err) { toast(errText(err)); }
    }
  };
}
async function blockUser(u) {
  if (!(await confirmSheet(t('block_user', { u: u.username }), t('block_q'), t('block')))) return;
  try { await api(`/api/users/${u.id}/block`, { method: 'POST' }); toast(t('blocked_toast')); render(); } catch (e) { toast(errText(e)); }
}
const REASONS = ['spam', 'nudity', 'hate', 'bullying', 'violence', 'selfharm', 'illegal', 'impersonation', 'minor', 'threat', 'other'];
function reportSheet(type, id) {
  const b = openSheet(`<h3>${t('report')}</h3><div class="body"><p class="muted small center" style="margin-top:0">${t('report_intro')}</p></div>
    <div class="list">${REASONS.map((r) => `<button class="menu-li" data-r="${r}">${esc(t('reason_' + r))}</button>`).join('')}</div>`);
  b.onclick = (e) => {
    const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return;
    const b2 = openSheet(`<h3>${esc(t('reason_' + r))}</h3><div class="body">
      ${['selfharm', 'threat'].includes(r) ? `<div class="banner">${t('emergency_note')}</div>` : ''}
      <label class="field"><span>${t('report_details')}</span><textarea class="input" maxlength="500" id="rd"></textarea></label>
      <button class="btn primary block" id="rs">${t('send_report')}</button></div>`);
    b2.querySelector('#rs').onclick = async () => {
      try { await api('/api/reports', { method: 'POST', body: { targetType: type, targetId: id, reason: r, details: $('#rd').value } }); closeSheet(); toast(t('report_thanks')); } catch (err) { toast(errText(err)); }
    };
  };
}

// Reposts: share a public post with your followers.
async function toggleRepost(id, el) {
  const on = !el.classList.contains('on');
  try {
    const r = await api(`/api/posts/${id}/repost`, { method: on ? 'POST' : 'DELETE' });
    $$(`[data-a=repost][data-id="${id}"]`).forEach((b) => { b.classList.toggle('on', r.reposted); b.setAttribute('aria-pressed', r.reposted); const n = b.querySelector('.n'); if (n) n.textContent = r.reposts ? nf(r.reposts) : ''; });
    toast(t(r.reposted ? 'reposted_toast' : 'unreposted_toast'));
  } catch (e) { toast(errText(e)); }
}
// ---------------------------------------------------------------- comments
async function openComments(id) {
  let replyTo = null;
  const b = openSheet(`<h3>${t('comments')}</h3><div id="clist" class="list" style="min-height:120px"><div class="spin"></div></div>
    <div class="composer-wrap" style="position:sticky;bottom:calc(-16px - var(--safe-b));margin-bottom:calc(-16px - var(--safe-b));background:var(--bg)">
      <div class="reply-to" id="rto" hidden></div>
      <form class="composer" id="cform" style="padding-bottom:calc(10px + var(--safe-b))">${av(S.me, 32)}
      <input class="input" id="ctext" maxlength="1000" placeholder="${t('add_comment')}" autocomplete="off" aria-label="${t('add_comment')}"><button>${t('post_btn')}</button></form></div>`);
  const one = (c, reply) => `<div class="li cmt ${reply ? 'reply' : ''}" style="align-items:flex-start" data-cid="${c.id}">
      <a href="#/u/${esc(c.user.username)}" data-a="user" data-u="${esc(c.user.username)}">${av(c.user, reply ? 26 : 34)}</a>
      <div class="t"><div><a data-a="user" data-u="${esc(c.user.username)}" href="#/u/${esc(c.user.username)}">${nameTag(c.user)}</a>${c.byAuthor ? ` <span class="chip tiny">${t('author')}</span>` : ''} <span class="muted small">${esc(ago(c.createdAt))}</span></div>
        <div class="cap">${richText(c.text)}</div>${trBtn(c.text)}${c.hidden ? `<small style="color:var(--danger)">${t('comment_hidden')}</small>` : ''}${c.creatorLiked ? `<div class="creator-liked">${ic('i-heart-f')} ${t('liked_by_creator')}</div>` : ''}
        <div class="cmt-acts"><button data-creply="${reply ? c.parentId : c.id}" data-cu="${esc(c.user.username)}">${t('reply')}</button>
          ${c.canDelete ? `<button data-cdel="${c.id}">${t('delete')}</button>` : `<button data-crep="${c.id}">${t('report')}</button>`}</div></div>
      <button class="ib clike ${c.liked ? 'on' : ''}" data-clike="${c.id}" aria-label="${t('like')}">${ic(c.liked ? 'i-heart-f' : 'i-heart')}<span>${c.likes ? nf(c.likes) : ''}</span></button></div>`;
  const load = async (scroll = true) => {
    try {
      const { comments } = await api(`/api/posts/${id}/comments`);
      const top = comments.filter((c) => !c.parentId), kids = (pid) => comments.filter((c) => c.parentId === pid);
      $('#clist').innerHTML = top.length ? top.map((c) => one(c, false) + kids(c.id).map((r) => one(r, true)).join('')).join('')
        : `<p class="center muted" style="padding:30px 16px">${t('no_comments')}</p>`;
      if (scroll) { const box = $('#sheet-body').parentElement; box.scrollTop = box.scrollHeight; }
    } catch (e) { $('#clist').innerHTML = `<p class="center muted">${errText(e)}</p>`; }
  };
  const setReply = (cid, user) => {
    replyTo = cid; const r = $('#rto');
    if (!cid) { r.hidden = true; $('#ctext').placeholder = t('add_comment'); return; }
    r.hidden = false; r.innerHTML = `${t('replying_to', { u: esc(user) })} <button type="button" id="rtox" aria-label="${t('cancel')}">${ic('i-close')}</button>`;
    $('#rtox').onclick = () => setReply(null);
    const inp = $('#ctext'); if (!inp.value) inp.value = '@' + user + ' '; inp.focus();
  };
  load();
  b.onclick = async (e) => {
    const d = e.target.closest('[data-cdel]'), r = e.target.closest('[data-crep]'), l = e.target.closest('[data-clike]'), rp = e.target.closest('[data-creply]');
    if (d) { try { await api('/api/comments/' + d.dataset.cdel, { method: 'DELETE' }); load(false); } catch (err) { toast(errText(err)); } }
    if (r) reportSheet('comment', Number(r.dataset.crep));
    if (rp) setReply(Number(rp.dataset.creply), rp.dataset.cu);
    if (l) {
      const on = !l.classList.contains('on');
      l.classList.toggle('on', on); l.querySelector('use').setAttribute('href', on ? '#i-heart-f' : '#i-heart');
      try { const x = await api(`/api/comments/${l.dataset.clike}/like`, { method: on ? 'POST' : 'DELETE' }); l.querySelector('span').textContent = x.likes ? nf(x.likes) : ''; }
      catch (err) { l.classList.toggle('on', !on); toast(errText(err)); }
    }
  };
  $('#cform').onsubmit = async (e) => {
    e.preventDefault();
    const inp = $('#ctext'), v = inp.value.trim(); if (!v) return;
    inp.value = ''; inp.disabled = true;
    try { await api(`/api/posts/${id}/comments`, { method: 'POST', body: { text: v, parentId: replyTo } }); setReply(null); await load(); } catch (err) { inp.value = v; toast(errText(err)); }
    inp.disabled = false; inp.focus();
  };
}

// ---------------------------------------------------------------- video autoplay in feeds
// Music on photo posts starts by itself when the post is on screen (after your first tap anywhere, browsers allow sound).
const feedAudio = new Audio(); feedAudio.loop = true;
addEventListener('pointerdown', () => {
  if (S.muted === undefined || S.autoSound !== false) { S.soundUnlocked = true; }
  let pref = null; try { pref = localStorage.getItem('kring-muted'); } catch {}
  if (pref !== '1' && S.muted) { S.muted = false; $$('video[data-feed]').forEach((x) => { x.muted = false; }); $$('.snd use, [data-r=mute] use').forEach((u) => u.setAttribute('href', '#i-sound')); $$('.reel').forEach((r) => { if (!r.querySelector('video')?.paused) reelSound(r, true); }); }
  // Browsers block sound until the first tap: start the music of the post that is already on screen.
  setTimeout(() => { if (S.audioPost?.isConnected && feedAudio.paused && !S.muted && feedAudio.src) feedAudio.play().catch(() => {}); const sa = document.querySelector('.mv-music audio'); if (sa && sa.paused && !S.muted) sa.play().catch(() => {}); }, 50);
}, { once: true });
function autoplay(root) {
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      const v = en.target;
      if (v.tagName === 'ARTICLE') {
        if (en.isIntersecting && en.intersectionRatio > 0.6) { if (feedAudio.dataset.src !== v.dataset.audio && v.dataset.audio) { feedAudio.src = v.dataset.audio; feedAudio.dataset.src = v.dataset.audio; } feedAudio.muted = S.muted; feedAudio.play().catch(() => {}); S.audioPost = v; }
        else if (S.audioPost === v) feedAudio.pause();
        continue;
      }
      if (en.isIntersecting && en.intersectionRatio > 0.6) { v.muted = S.muted; v.preload = 'auto'; v.play().catch(() => {}); } else v.pause();
    }
  }, { threshold: [0, 0.6, 1] });
  // How long a photo post stays on screen (dwell time) – only sent when it was looked at for at least a second.
  const dwell = new IntersectionObserver((ents) => { for (const en of ents) { const a = en.target; if (en.isIntersecting && en.intersectionRatio > 0.6) a._seen = Date.now(); else if (a._seen) { const ms = Date.now() - a._seen; a._seen = 0; if (ms >= 1000) api('/api/views', { method: 'POST', body: { postId: Number(a.dataset.post), ms, completed: ms > 4000 } }).catch(() => {}); } } }, { threshold: [0, 0.6] });
  const scan = () => { $$('video[data-feed]:not([data-io]), article[data-audio]:not([data-io])', root).forEach((v) => { v.dataset.io = 1; io.observe(v); }); $$('article.post:not([data-dw])', root).forEach((a) => { a.dataset.dw = 1; dwell.observe(a); }); };
  scan();
  const cd = setInterval(() => $$('[data-countdown]', root).forEach((el) => { el.textContent = countdown(Number(el.dataset.countdown)); }), 1000);
  return { scan, stop: () => { io.disconnect(); dwell.disconnect(); clearInterval(cd); feedAudio.pause(); } };
}
function countdown(ts) {
  let s = Math.max(0, Math.floor((ts - Date.now()) / 1000));
  const d = Math.floor(s / 86400); s %= 86400; const h = Math.floor(s / 3600); s %= 3600; const m = Math.floor(s / 60); s %= 60;
  return `${d}d ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
// Pull down at the top of a page to refresh (phones).
function pullToRefresh() {
  let y0 = null, d = 0; const ind = document.createElement('div'); ind.className = 'ptr'; ind.innerHTML = '<span></span>'; document.body.appendChild(ind);
  const ts = (e) => { y0 = scrollY <= 0 && !document.querySelector('.sheet.open, .viewer:not([hidden]), .txe') ? e.touches[0].clientY : null; d = 0; };
  const tm = (e) => { if (y0 === null) return; d = Math.max(0, Math.min(120, (e.touches[0].clientY - y0) * 0.5)); ind.style.transform = `translate(-50%, ${d - 50}px) rotate(${d * 3}deg)`; ind.classList.toggle('ready', d > 70); };
  const te = () => { if (y0 === null) return; y0 = null; if (d > 70) { ind.classList.add('spin'); setTimeout(() => render(), 150); } else ind.style.transform = ''; };
  addEventListener('touchstart', ts, { passive: true }); addEventListener('touchmove', tm, { passive: true }); addEventListener('touchend', te);
  return () => { removeEventListener('touchstart', ts); removeEventListener('touchmove', tm); removeEventListener('touchend', te); ind.remove(); };
}
// Coming back to the app: update badges and stories straight away.
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) { refreshBadges(); loadMoments(); } });
function infinite(sentinel, fn) {
  const io = new IntersectionObserver(async (ents) => { if (ents[0].isIntersecting && !infinite.busy) { infinite.busy = true; try { await fn(); } finally { infinite.busy = false; } } }, { rootMargin: '800px' });
  io.observe(sentinel); return () => io.disconnect();
}

// ---------------------------------------------------------------- HOME
route(/^\/$/, async () => {
  const v = shell(`<header class="topbar"><span class="wordmark mobile-only"><svg><use href="#logo"/></svg>kring</span><span class="grow desk-only"></span>
      <a class="ib" href="#/notifications" aria-label="${t('notifications')}">${ic('i-heart')}<span class="dot" data-badge="notif" hidden></span></a>
      <a class="ib" href="#/messages" aria-label="${t('messages')}">${ic('i-send')}<span class="dot" data-badge="msg" hidden></span></a>
      <a class="ib" href="#/settings" aria-label="${t('settings')}">${ic('i-settings')}</a></header>
    <div class="feed-tabs"><button data-ft="following" class="${S.query.get('feed') === 'foryou' ? '' : 'on'}">${t('following')}</button><button data-ft="foryou" class="${S.query.get('feed') === 'foryou' ? 'on' : ''}">${t('for_you')}</button></div>
    ${appNudge()}${challengeCard()}<div id="featured"></div>${!S.me.pickedCount && Date.now() - (S.me.createdAt || 0) < 14 * 864e5 ? `<a class="nudge" href="#/settings/interests" style="text-decoration:none;color:inherit"><span style="font-size:28px">✨</span><div class="grow"><b>${t('pick_nudge')}</b><small>${t('pick_nudge_sub')}</small></div></a>` : ''}<div id="moments" class="moments"></div><div id="sugg"></div><div id="feed"></div><div id="sent" class="load-more"><div class="spin"></div></div>`);
  const forYou = S.query.get('feed') === 'foryou';
  $$('[data-ft]').forEach((b) => (b.onclick = () => go(b.dataset.ft === 'foryou' ? '/?feed=foryou' : '/')));
  if (forYou) { $('#moments').remove(); $('#sugg').remove(); } else { loadMoments(); loadSuggestions(); }
  loadFeatured($('#featured'));
  let next = null, done = false, count = 0;
  const ap = autoplay(v);
  const load = async () => {
    if (done) return;
    try {
      const r = await api('/api/feed?tab=' + (forYou ? 'foryou' : 'following') + (next ? '&before=' + encodeURIComponent(next) : ''));
      let html = '';
      r.posts.forEach((p, i) => { html += postCard(p); if ((i + 1) % 5 === 0 && r.ads[Math.floor(i / 5)]) html += adCard(r.ads[Math.floor(i / 5)]); });
      $('#feed').insertAdjacentHTML('beforeend', html); count += r.posts.length;
      next = r.next; if (!next) { done = true; $('#sent').innerHTML = count ? `<p class="muted small">${t('all_caught_up')}</p>` : ''; if (!count) $('#feed').innerHTML = homeEmpty(); }
      ap.scan();
    } catch (e) { $('#sent').innerHTML = `<button class="btn" data-a="reload">${t('retry')}</button>`; done = true; }
  };
  await load();
  const stopInf = infinite($('#sent'), load);
  // Live: check for new posts every 45 s and show a "New posts" button (like the big apps); stories refresh too.
  const firstId = Number($('#feed [data-post]')?.dataset.post || 0);
  const live = setInterval(async () => {
    if (document.hidden) return;
    if (!forYou) loadMoments();
    try { const r = await api('/api/feed?tab=' + (forYou ? 'foryou' : 'following')); const top = r.posts?.[0];
      if (!forYou && top && top.id !== firstId && !$('.new-pill')) { v.insertAdjacentHTML('beforeend', `<button class="new-pill">${ic('i-back')} ${t('new_posts')}</button>`); $('.new-pill').onclick = () => { scrollTo({ top: 0, behavior: 'smooth' }); render(); }; } } catch {}
  }, 45000);
  const stopPull = pullToRefresh();
  return () => { ap.stop(); stopInf(); clearInterval(live); stopPull(); };
});
async function loadSuggestions() {
  let users = []; try { users = (await api('/api/suggestions')).users; } catch { return; }
  if (!users.length) return;
  const why = (u) => u.reason === 'follows_you' ? t('follows_you') : u.reason === 'mutual' ? t('mutual_n', { n: u.mutual }) : u.ai ? t('ai_account_short') : t('popular_on_kring');
  const card = (u) => `<div class="sug-card"><button class="sug-x" data-hide="${u.id}" aria-label="${t('close')}">${ic('i-close')}</button><a href="#/u/${esc(u.username)}" class="sug-av">${av(u, 64)}</a><a href="#/u/${esc(u.username)}">${nameTag(u)}</a><small>${esc(why(u))}</small>${followBtn(u.id, null, 'btn sm block')}</div>`;
  const following = S.me.followingCount ?? 0;
  const strip = $('#sugg');
  if (strip && following < 15) strip.innerHTML = `<div class="sug"><div class="sug-h"><b>${t('suggested_for_you')}</b><a href="#/explore" class="small">${t('see_all')}</a></div><div class="sug-row">${users.slice(0, 12).map(card).join('')}</div></div>`;
  if (innerWidth >= 1200 && !$('.side-col')) {
    $('#view').insertAdjacentHTML('afterend', `<aside class="side-col"><a class="li" href="#/u/${esc(S.me.username)}" style="padding:8px 0">${av(S.me, 48)}<div class="t">${nameTag(S.me)}<small>${esc(S.me.displayName)}</small></div></a>
      <div class="sug-h" style="padding:14px 0 6px"><b class="muted">${t('suggested_for_you')}</b></div>
      ${users.slice(0, 6).map((u) => `<div class="li" style="padding:6px 0;min-height:0"><a href="#/u/${esc(u.username)}">${av(u, 38)}</a><div class="t"><a href="#/u/${esc(u.username)}">${nameTag(u)}</a><small>${esc(why(u))}</small></div>${followBtn(u.id, null, 'link-btn')}</div>`).join('')}
      <p class="muted small" style="margin-top:22px">Kring · ${t('made_in_europe')} 🇪🇺<br><a href="#/legal/rules">${t('community_rules')}</a> · <a href="#/legal/privacy">${t('privacy_policy')}</a> · <a href="#/legal/terms">${t('terms')}</a></p></aside>`);
  }
  document.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = () => b.closest('.sug-card').remove()));
}
function homeEmpty() {
  return `<div class="empty"><svg style="width:84px;height:84px"><use href="#logo"/></svg><h2>${t('welcome_title', { name: S.me.displayName })}</h2><p>${t('welcome_text')}</p>
    <div class="row wrap" style="justify-content:center"><a class="btn primary" href="#/explore">${t('find_people')}</a><a class="btn" href="#/create">${t('first_post')}</a></div></div>`;
}
async function loadMoments() {
  const el = $('#moments'); if (!el) return;
  let groups = [];
  try { groups = (await api('/api/moments')).groups; } catch {}
  S.momentGroups = groups;
  const seen = LS.get('kring-seen', {});
  const mine = groups.find((g) => g.user.id === S.me.id);
  el.innerHTML = `${mine ? '' : `<a class="mo" href="#/create?moment=1"><span style="position:relative">${av(S.me, 64)}<span class="add">${ic('i-plus', 'i')}</span></span><span>${t('you')}</span></a>`}
    ${groups.map((g) => { const last = g.items.at(-1).createdAt; const isSeen = (seen[g.user.id] || 0) >= last;
      return `<button class="mo" data-a="moments" data-uid="${g.user.id}"><span class="ring ${isSeen ? 'seen' : ''}">${av(g.user, 60)}</span><span>${g.user.id === S.me.id ? t('you') : esc(g.user.username)}</span></button>`; }).join('')}`;
}

// ---------------------------------------------------------------- story stickers
const WEATHER_ICON = (c) => (c === 0 ? '☀️' : c <= 2 ? '🌤️' : c === 3 ? '☁️' : c <= 48 ? '🌫️' : c <= 67 ? '🌧️' : c <= 77 ? '❄️' : c <= 82 ? '🌦️' : c <= 86 ? '🌨️' : '⛈️');
function stickerInner(s, post) {
  switch (s.type) {
    case 'location': return `${ic('i-pin')}<span>${esc(s.text)}</span>`;
    case 'weather': return `<span class="big">${WEATHER_ICON(s.code)}</span><span><b>${s.temp}°C</b>${s.place ? `<small>${esc(s.place)}</small>` : ''}</span>`;
    case 'time': return `${ic('i-clock')}<span>${esc(s.text)}</span>`;
    case 'mention': return `<span>@${esc(s.text)}</span>`;
    case 'hashtag': return `<span>#${esc(s.text)}</span>`;
    case 'emoji': return `<span class="emoji">${esc(s.text)}</span>`;
    case 'poll': {
      const total = (s.counts || []).reduce((a, b) => a + b, 0), voted = s.mine !== null && s.mine !== undefined;
      return `<b class="q">${esc(s.q)}</b>${s.options.map((o, i) => `<button class="opt ${s.mine === i ? 'mine' : ''}" data-vote="${i}" ${post ? '' : 'disabled'}>${voted || !post ? `<i style="width:${total ? Math.round(((s.counts?.[i] || 0) / total) * 100) : 0}%"></i>` : ''}<span>${esc(o)}</span>${voted ? `<em>${total ? Math.round((s.counts[i] / total) * 100) : 0}%</em>` : ''}</button>`).join('')}`;
    }
    case 'chain': return `<b class="q">${esc(s.q)}</b><small>${t('chain_count', { n: s.count || 0 })}</small>${post && !post.mine ? `<button class="chain-btn" data-chain>${t('chain_join')} ›</button>` : ''}`;
    case 'post': return `<span class="sp-card">${ic('i-image')} <b>@${esc(s.user || '')}</b><small>${t('view_post')} ›</small></span>`;
    case 'ask': return `<b class="q">${esc(s.q)}</b>${post && post.mine ? `<span class="ask-in">${t('ask_answers', { n: s.answers || 0 })}</span>` : `<button class="ask-in" data-ask ${post ? '' : 'disabled'}>${t('ask_ph')}</button>`}`;
    case 'slider': { const v = s.mine ?? 50, done = s.mine !== null && s.mine !== undefined;
      return `<b class="q">${esc(s.q)}</b><div class="sl-wrap"><input type="range" min="0" max="100" value="${v}" data-slide ${post && !done && !post.mine ? '' : 'disabled'} style="--e:'${esc(s.emoji)}'"><span class="sl-emo" style="left:${v}%">${esc(s.emoji)}</span>${done || (post && post.mine) ? `<i class="sl-avg" style="left:${s.avg ?? 50}%" title="${t('slider_avg')}"></i>` : ''}</div>${done || (post && post.mine) ? `<small>${t('slider_result', { n: s.votes || 0, a: s.avg ?? '–' })}</small>` : ''}`; }
    case 'countdown': return `<b class="q">${esc(s.q)}</b><span class="cd" data-cd="${s.at}">${cdText(s.at)}</span>${post && !post.mine ? `<button class="cd-btn ${s.reminded ? 'on' : ''}" data-remind>${s.reminded ? '✓ ' + t('cd_reminded') : '🔔 ' + t('cd_remind')}</button>` : ''}`;
    case 'draw': return `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none">${(s.paths || []).map((pth) => `<polyline points="${pth.pts.map((pt) => pt.join(',')).join(' ')}" fill="none" stroke="${esc(pth.c)}" stroke-width="${pth.w}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join('')}</svg>`;
    default: return s.type === 'text' && s.font ? stxHTML(s) : `<span${s.color ? ` style="color:${esc(s.color)}"` : ''}>${esc(s.text || '')}</span>`;
  }
}
function cdText(at) {
  const ms = at - Date.now(); if (ms <= 0) return t('cd_done');
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4), sec = Math.floor((ms % 6e4) / 1e3);
  return d ? `${d}${t('cd_d')} ${h}${t('cd_h')} ${m}m` : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
setInterval(() => { for (const el of document.querySelectorAll('[data-cd]')) el.textContent = cdText(Number(el.dataset.cd)); }, 1000);
function stickerHTML(s, i, { post = null, edit = false } = {}) {
  const tag = (s.type === 'mention' || s.type === 'post' || s.type === 'hashtag') && !edit ? 'a' : 'div';
  const href = s.type === 'mention' && !edit ? ` href="#/u/${esc(s.text)}"` : s.type === 'post' && !edit ? ` href="#/p/${Number(s.pid)}"` : s.type === 'hashtag' && !edit ? ` href="#/tag/${encodeURIComponent(String(s.text).toLowerCase())}"` : '';
  return `<${tag} class="stk stk-${s.type} st${s.style || 0}${s.type === 'text' && s.font ? ' stk-rich' : ''}" data-stk="${i}"${href} style="left:${s.x * 100}%;top:${s.y * 100}%;transform:translate(-50%,-50%) rotate(${s.rot || 0}deg) scale(${s.scale || 1})">${stickerInner(s, post)}${edit ? `<button class="stk-x" data-stkx="${i}" aria-label="${t('delete')}">×</button>` : ''}</${tag}>`;
}
// Screenshot alerts: computers report the screenshot key; phones don't tell websites, so this only works there.
addEventListener('keyup', (e) => {
  const shot = e.key === 'PrintScreen' || (e.metaKey && e.shiftKey && ['3', '4', '5', 's', 'S'].includes(e.key)) || (e.key === 's' && e.shiftKey && (e.metaKey || e.getModifierState?.('OS')));
  const p = S.viewingPost; if (!shot || !p || p.mine) return;
  api(`/api/posts/${p.id}/screenshot`, { method: 'POST' }).catch(() => {}); toast(t('screenshot_reported'));
});
// View-once stories are hidden as soon as the page loses focus (makes screen recording on computers harder).
addEventListener('blur', () => { if (S.viewingPost?.viewOnce) $('#viewer')?.classList.add('blurred'); });
addEventListener('focus', () => $('#viewer')?.classList.remove('blurred'));
async function openHighlight(id) {
  try { const r = await api('/api/highlights/' + id); if (!r.items.length) return toast(t('nothing_yet'));
    mv = { groups: [{ user: r.user, items: r.items, highlight: r.highlight }], gi: 0, i: 0, timer: null }; document.body.style.overflow = 'hidden'; showMoment(); } catch (e) { toast(errText(e)); }
}
// ---------------------------------------------------------------- moments viewer
// Album recap: a full-screen slideshow with a Kring Sound, made in the browser.
function playRecap(r) {
  const v = $('#viewer'); let i = -1, timer = null;
  document.body.style.overflow = 'hidden'; v.hidden = false;
  v.innerHTML = `<div class="mv-bars">${r.items.map(() => '<i><b></b></i>').join('')}</div>
    <div class="mv-head"><b style="color:#fff">${esc(r.title)}</b><span class="grow"></span>${r.sound ? `<span class="small" style="color:#fff;opacity:.8">♪ ${esc(r.sound.title)}</span>` : ''}<button class="ib" data-rc="close" aria-label="${t('close')}">${ic('i-close')}</button></div>
    <div class="mv-media recap-stage" id="rcs"><div class="recap-title"><svg><use href="#logo"/></svg><b>${esc(r.title)}</b></div></div>
    ${r.sound ? `<audio id="rca" src="${esc(r.sound.url)}" loop></audio>` : ''}`;
  const audio = $('#rca'); audio?.play().catch(() => {});
  const close = () => { clearTimeout(timer); audio?.pause(); v.hidden = true; v.innerHTML = ''; document.body.style.overflow = ''; };
  const next = () => {
    i++;
    if (i >= r.items.length) return close();
    const it = r.items[i];
    const img = document.createElement('img'); img.src = it.src; img.alt = ''; img.className = 'kb kb' + (i % 4);
    const stage = $('#rcs'); if (!stage) return;
    stage.appendChild(img);
    requestAnimationFrame(() => img.classList.add('in'));
    setTimeout(() => { while (stage.children.length > 2) stage.removeChild(stage.firstChild); }, 900);
    const bar = v.querySelector(`.mv-bars i:nth-child(${i + 1}) b`); if (bar) { bar.style.transition = 'width 2600ms linear'; requestAnimationFrame(() => { bar.style.width = '100%'; }); }
    timer = setTimeout(next, 2600);
  };
  timer = setTimeout(next, 1400);
  v.onclick = (e) => { if (e.target.closest('[data-rc=close]')) close(); };
}
let mv = null;
function closeViewer() { $('#mva')?.pause(); S.viewingPost = null; if (!mv) return; clearTimeout(mv.timer); mv = null; const v = $('#viewer'); v.hidden = true; v.innerHTML = ''; document.body.style.overflow = ''; loadMoments(); }
function openMoments(uid) {
  const groups = S.momentGroups || []; const gi = groups.findIndex((g) => g.user.id === uid); if (gi < 0) return;
  mv = { groups, gi, i: 0, timer: null };
  document.body.style.overflow = 'hidden';
  showMoment();
}
function showMoment() {
  if (!mv) return;
  const g = mv.groups[mv.gi], p = g.items[mv.i], v = $('#viewer');
  clearTimeout(mv.timer); v.hidden = false;
  v.innerHTML = `<div class="mv-bars">${g.items.map((_, k) => `<i><b style="width:${k < mv.i ? 100 : 0}%"></b></i>`).join('')}</div>
    <div class="mv-head">${av(g.user, 34)}<a href="#/u/${esc(g.user.username)}" style="color:#fff">${nameTag(g.user)}</a><span style="opacity:.75;font-size:13px">${esc(ago(p.createdAt))}</span><span class="grow"></span>
      ${g.user.id === S.me.id ? `<button class="ib" data-mv="del" aria-label="${t('delete')}">${ic('i-trash')}</button>` : `<button class="ib" data-mv="report" aria-label="${t('report')}">${ic('i-dots')}</button>`}
      ${p.isVideo || p.music ? `<button class="ib" data-mv="mute" aria-label="${t('sound')}">${ic(S.storyMuted ? 'i-mute' : 'i-sound')}</button>` : ''}
      <button class="ib" data-mv="close" aria-label="${t('close')}">${ic('i-close')}</button></div>
    <div class="mv-media" data-mv="tap"><div class="stk-frame" style="aspect-ratio:${p.width && p.height ? p.width + '/' + p.height : '9/16'}">${p.isVideo ? `<video src="${esc(vsrc(p))}" playsinline autoplay ${S.storyMuted || (!!p.music?.url && !p.music.keep) ? 'muted' : ''}></video>` : `<img src="${esc(p.media)}" alt="">`}
      ${(p.stickers || []).map((st, i) => stickerHTML(st, i, { post: p })).join('')}</div></div>
    ${p.tags?.length ? `<div class="mv-tags">${p.tags.map((u) => `<a href="#/u/${esc(u.username)}">${av(u, 22)}${esc(u.username)}</a>`).join('')}</div>` : ''}
    ${p.caption ? `<div class="mv-cap">${richText(p.caption)}</div>` : ''}
    ${p.music ? `<div class="mv-music">${!p.music.url ? musicEmbed(p.music, true) : `<button class="music-chip on-dark" data-mv="snd">${ic('i-music')}<span>${esc(p.music.title)}${p.music.artist ? ' · ' + esc(p.music.artist) : ''}</span></button><audio id="mva" src="${esc(p.music.url || '')}" loop></audio>`}</div>` : ''}`;
  const mva = v.querySelector('#mva'); if (mva) { mva.muted = S.storyMuted; mva.play().catch(() => {}); }
  // Sound on by default (opening a story is a tap, so browsers allow it); if the browser still refuses, play muted.
  const sv = v.querySelector('video'); if (sv && !sv.muted) sv.play().catch(() => { sv.muted = true; sv.play().catch(() => {}); });
  const seen = LS.get('kring-seen', {}); seen[g.user.id] = Math.max(seen[g.user.id] || 0, p.createdAt); LS.set('kring-seen', seen);
  if (g.user.id !== S.me.id) api(`/api/posts/${p.id}/seen`, { method: 'POST' }).catch(() => {});
  S.viewingPost = p;
  if (p.viewOnce) v.insertAdjacentHTML('beforeend', `<div class="once-tag">${ic('i-eye')} ${t('view_once_tag')}</div>`);
  if (g.user.id === S.me.id && p.kind === 'moment') v.insertAdjacentHTML('beforeend', `<button class="mv-viewers" data-mv="viewers">${ic('i-eye')} ${nf(p.views || 0)}</button>`);
  v.classList.remove('has-reply', 'paused', 'typing');
  const bar = v.querySelector(`.mv-bars i:nth-child(${mv.i + 1}) b`);
  let total = 0, left = 0, startedAt = 0;
  const start = (ms) => { total = total || ms; left = ms; startedAt = Date.now(); requestAnimationFrame(() => { bar.style.transition = `width ${ms}ms linear`; bar.style.width = '100%'; }); clearTimeout(mv.timer); mv.timer = setTimeout(() => stepMoment(1), ms); };
  // Hold to pause (like you'd expect), let go to continue.
  const pause = () => { if (!total || mv.paused) return; mv.paused = true; clearTimeout(mv.timer); left = Math.max(300, left - (Date.now() - startedAt)); const w = bar.getBoundingClientRect().width / bar.parentElement.getBoundingClientRect().width * 100; bar.style.transition = 'none'; bar.style.width = w + '%'; v.querySelector('video')?.pause(); v.querySelector('#mva')?.pause(); v.classList.add('paused'); };
  const resume = () => { if (!mv.paused) return; mv.paused = false; v.classList.remove('paused'); v.querySelector('video')?.play().catch(() => {}); v.querySelector('#mva')?.play().catch(() => {}); start(left); };
  mv.pause = pause; mv.resume = resume;
  let holdT = null;
  const media = v.querySelector('.mv-media');
  media.addEventListener('pointerdown', (e) => { if (e.target.closest('.stk')) return; holdT = setTimeout(() => { pause(); mv.held = true; }, 220); });
  media.addEventListener('pointerup', () => { clearTimeout(holdT); if (mv.held) { setTimeout(() => { mv.held = false; }, 50); resume(); } });
  media.addEventListener('pointerleave', () => { clearTimeout(holdT); if (mv.held) { mv.held = false; resume(); } });
  // Reply, react or like (not on your own story).
  if (g.user.id !== S.me.id) {
    v.classList.add('has-reply');
    v.insertAdjacentHTML('beforeend', `<div class="mv-reply"><div class="mv-reacts">${['😂', '😮', '😍', '😢', '👏', '🔥'].map((x) => `<button data-react="${x}">${x}</button>`).join('')}</div>
      <form class="mv-form" id="mvf"><input class="input" id="mvr" maxlength="500" placeholder="${t('story_reply_ph', { u: esc(g.user.username) })}" autocomplete="off"><button class="ib ${p.liked ? 'on' : ''}" type="button" data-mv="like" aria-label="${t('like')}">${ic('i-heart')}</button><button class="ib" type="submit" aria-label="${t('send')}">${ic('i-send')}</button></form></div>`);
    const inp = v.querySelector('#mvr');
    inp.addEventListener('focus', () => { pause(); v.classList.add('typing'); });
    inp.addEventListener('blur', () => { v.classList.remove('typing'); if (!inp.value) resume(); });
    const sendReply = async (text) => { try { await api(`/api/posts/${p.id}/send`, { method: 'POST', body: { to: [g.user.id], text } }); toast(t('story_reply_sent')); } catch (err) { toast(errText(err)); } };
    v.querySelector('#mvf').onsubmit = async (e) => { e.preventDefault(); const text = inp.value.trim(); if (!text) return; inp.value = ''; inp.blur(); await sendReply(text); resume(); };
    v.querySelector('.mv-reacts').onclick = async (e) => { const b = e.target.closest('[data-react]'); if (!b) return; e.stopPropagation(); b.classList.add('pop'); setTimeout(() => b.classList.remove('pop'), 500); await sendReply(b.dataset.react); };
  }
  const vid = v.querySelector('video');
  if (vid) vid.onloadedmetadata = () => start(Math.min(60000, (vid.duration || 5) * 1000)); else start(5500);
  v.oninput = (e) => { const r = e.target.closest('[data-slide]'); if (r) { clearTimeout(mv.timer); const em = r.parentElement.querySelector('.sl-emo'); if (em) em.style.left = r.value + '%'; } };
  v.onchange = async (e) => {
    const r = e.target.closest('[data-slide]'); if (!r) return;
    const el = r.closest('.stk'), idx = Number(el.dataset.stk);
    try { const out = await api(`/api/posts/${p.id}/slide`, { method: 'POST', body: { value: Number(r.value) } }); p.stickers[idx] = out.slider; el.innerHTML = stickerInner(out.slider, p); } catch (err) { toast(errText(err)); }
    mv.timer = setTimeout(() => stepMoment(1), 3000);
  };
  v.onclick = async (e) => {
    const k = e.target.closest('[data-mv]')?.dataset.mv;
    if (k === 'close') closeViewer();
    else if (k === 'del') { clearTimeout(mv.timer); if (await confirmSheet(t('delete'), t('delete_post_q'), t('delete'))) { await api('/api/posts/' + p.id, { method: 'DELETE' }).catch(() => {}); closeViewer(); } else showMoment(); }
    else if (k === 'report') { clearTimeout(mv.timer); reportSheet('post', p.id); }
    else if (e.target.closest('[data-vote]')) {
      e.stopPropagation(); clearTimeout(mv.timer);
      const btn = e.target.closest('[data-vote]'), el = btn.closest('.stk');
      try { const r = await api(`/api/posts/${p.id}/vote`, { method: 'POST', body: { option: Number(btn.dataset.vote) } }); const idx = Number(el.dataset.stk); p.stickers[idx] = r.poll; el.innerHTML = stickerInner(r.poll, p); } catch (err) { toast(errText(err)); }
      mv.timer = setTimeout(() => stepMoment(1), 4000);
    }
    else if (e.target.closest('[data-ask]')) {
      e.stopPropagation(); clearTimeout(mv.timer);
      const b2 = openSheet(`<h3>${esc((p.stickers || []).find((x) => x.type === 'ask')?.q || '')}</h3><div class="body"><textarea class="input" id="ansv" maxlength="200" placeholder="${t('ask_ph')}"></textarea><div style="height:8px"></div><button class="btn primary block" id="anss">${t('send')}</button><p class="hint">${t('ask_private')}</p></div>`);
      b2.querySelector('#ansv').focus();
      b2.querySelector('#anss').onclick = async () => { try { await api(`/api/posts/${p.id}/answer`, { method: 'POST', body: { text: b2.querySelector('#ansv').value } }); closeSheet(); toast(t('ask_sent')); } catch (err) { toast(errText(err)); } mv.timer = setTimeout(() => stepMoment(1), 2500); };
    }
    else if (e.target.closest('[data-remind]')) {
      e.stopPropagation(); clearTimeout(mv.timer);
      const el = e.target.closest('.stk'), idx = Number(el.dataset.stk);
      try { const r = await api(`/api/posts/${p.id}/remind`, { method: 'POST' }); p.stickers[idx] = { ...p.stickers[idx], reminded: r.reminded }; el.innerHTML = stickerInner(p.stickers[idx], p); toast(r.reminded ? t('cd_reminded') : t('done')); } catch (err) { toast(errText(err)); }
      mv.timer = setTimeout(() => stepMoment(1), 3000);
    }
    else if (e.target.closest('[data-slide]')) { e.stopPropagation(); clearTimeout(mv.timer); }
    else if (e.target.closest('a.stk')) { closeViewer(); }
    else if (k === 'viewers') { mv.pause?.(); clearTimeout(mv.timer); storyInsights(p, () => { mv.resume?.(); }); }
    else if (k === 'like') { e.stopPropagation(); const b = e.target.closest('[data-mv=like]'); const on = !p.liked; p.liked = on; b.classList.toggle('on', on); try { await api(`/api/posts/${p.id}/like`, { method: on ? 'POST' : 'DELETE' }); } catch {} }
    else if (e.target.closest('[data-chain]')) { e.stopPropagation(); clearTimeout(mv.timer); const st = (p.stickers || []).find((x) => x.type === 'chain'); closeViewer(); S.chainDraft = { q: st.q, root: st.root || p.id }; go('/create?moment=1'); }
    else if (k === 'mute') { e.stopPropagation(); S.storyMuted = !S.storyMuted; try { localStorage.setItem('kring-story-muted', S.storyMuted ? '1' : '0'); } catch {}
      const vv = v.querySelector('video'), aa = v.querySelector('#mva'); if (vv && !(p.music?.url && !p.music.keep)) { vv.muted = S.storyMuted; vv.play().catch(() => {}); } if (aa) { aa.muted = S.storyMuted; if (!S.storyMuted) aa.play().catch(() => {}); }
      v.querySelector('[data-mv=mute] use')?.setAttribute('href', S.storyMuted ? '#i-mute' : '#i-sound'); }
    else if (k === 'snd') { const a = v.querySelector('#mva'); if (a) a.paused ? a.play() : a.pause(); }
    else if (k === 'tap' && !e.target.closest('a') && !mv.held && !e.target.closest('.mv-reply')) stepMoment(e.clientX < innerWidth / 3 ? -1 : 1);
  };
}
// Story insights: who viewed it, likes, replies, answers – a bottom panel like the big apps.
async function storyInsights(p, onClose) {
  let d; try { d = await api(`/api/posts/${p.id}/viewers`); } catch (err) { toast(errText(err)); onClose?.(); return; }
  const hasAsk = (p.stickers || []).some((x) => x.type === 'ask');
  const answers = hasAsk ? (await api(`/api/posts/${p.id}/answers`).catch(() => ({ answers: [] }))).answers : [];
  let tab = 'views', q = '';
  const row = (u) => `<a class="vw-row" href="#/u/${esc(u.username)}">${av(u, 44)}<span class="grow"><b>${esc(u.displayName || u.username)}</b>${u.verified ? ic('i-check', 'vb') : ''}<small>@${esc(u.username)}${u.reply ? ' · ' + esc(u.reply.slice(0, 40)) : ''}</small></span>
    <span class="vw-icons">${u.screenshot ? `<span title="${t('took_screenshot')}">📸</span>` : ''}${u.voted ? `<span title="${t('voted')}">${ic('i-poll')}</span>` : ''}${u.reply ? `<span title="${t('replied')}">${ic('i-send')}</span>` : ''}${u.liked ? `<span class="vw-heart" title="${t('like')}">${ic('i-heart')}</span>` : ''}</span></a>`;
  const body = () => {
    if (tab === 'answers') return answers.length ? answers.map((a) => `<a class="vw-row" href="#/u/${esc(a.user.username)}">${av(a.user, 44)}<span class="grow"><b>${esc(a.user.displayName || a.user.username)}</b><span class="vw-answer">${esc(a.text)}</span></span></a>`).join('') : `<p class="muted center pad">${t('ask_none')}</p>`;
    const list = d.viewers.filter((u) => (tab === 'likes' ? u.liked : true) && (!q || (u.username + ' ' + (u.displayName || '')).toLowerCase().includes(q)));
    return list.length ? list.map(row).join('') : `<p class="muted center pad">${t(tab === 'likes' ? 'no_likes_yet' : 'no_viewers')}</p>`;
  };
  const b = openSheet(`<div class="vw"><div class="vw-thumb">${p.isVideo ? `<video src="${esc(vsrc(p))}" muted playsinline></video>` : `<img src="${esc(p.media)}" alt="">`}</div>
    <div class="vw-stats"><div><b>${nf(d.total)}</b><small>${t('viewers')}</small></div><div><b>${nf(d.likes)}</b><small>${t('likes_word')}</small></div><div><b>${nf(d.replies)}</b><small>${t('replies_word')}</small></div>${d.screenshots ? `<div><b>${nf(d.screenshots)}</b><small>📸</small></div>` : ''}</div>
    <div class="seg vw-tabs"><button data-vt="views" class="on">${ic('i-eye')} ${nf(d.total)}</button><button data-vt="likes">${ic('i-heart')} ${nf(d.likes)}</button>${hasAsk ? `<button data-vt="answers">${ic('i-send')} ${nf(answers.length)}</button>` : ''}</div>
    <input class="input vw-search" id="vwq" placeholder="${t('search_people')}" autocomplete="off">
    <div class="vw-list" id="vwl">${body()}</div></div>`, { onClose });
  b.querySelector('.vw-tabs').onclick = (e) => { const x = e.target.closest('[data-vt]'); if (!x) return; tab = x.dataset.vt; b.querySelectorAll('[data-vt]').forEach((y) => y.classList.toggle('on', y === x)); b.querySelector('#vwq').hidden = tab === 'answers'; b.querySelector('#vwl').innerHTML = body(); };
  b.querySelector('#vwq').oninput = (e) => { q = e.target.value.trim().toLowerCase(); b.querySelector('#vwl').innerHTML = body(); };
  b.querySelector('#vwl').onclick = (e) => { if (e.target.closest('a')) { closeSheet(); closeViewer(); } };
}
function stepMoment(d) {
  if (!mv) return;
  $('#mva')?.pause();
  mv.i += d;
  if (mv.i < 0) { if (mv.gi > 0) { mv.gi--; mv.i = mv.groups[mv.gi].items.length - 1; } else mv.i = 0; }
  if (mv.i >= mv.groups[mv.gi].items.length) { mv.gi++; mv.i = 0; if (mv.gi >= mv.groups.length) return closeViewer(); }
  showMoment();
}

// ---------------------------------------------------------------- EXPLORE
route(/^\/tag\/([^/]+)$/, async (raw) => {
  const tag = decodeURIComponent(raw), sort = S.query.get('sort') || 'top';
  shell(topbar('#' + tag) + '<div id="tv"><div class="spin"></div></div>', { wide: true });
  let d; try { d = await api(`/api/tags/${encodeURIComponent(tag)}?sort=${sort}`); } catch (e) { $('#tv').innerHTML = `<p class="pad">${errText(e)}</p>`; return; }
  $('#tv').innerHTML = `<div class="tag-head"><span class="tag-big">#</span><div class="grow"><h2>#${esc(d.tag)}</h2><small class="muted">${t('tag_posts', { n: nf(d.count) })} · ${t('tag_followers', { n: nf(d.followers) })}</small></div>
      <button class="btn ${d.following ? '' : 'primary'}" id="tfol">${t(d.following ? 'following' : 'follow')}</button></div>
    <div class="seg" style="margin:0 16px 12px"><button data-s="top" class="${sort === 'top' ? 'on' : ''}">${t('tag_top')}</button><button data-s="recent" class="${sort === 'recent' ? 'on' : ''}">${t('tag_recent')}</button></div>
    ${d.posts.length ? `<div class="grid3 explore-grid">${d.posts.map(gridCell).join('')}</div>` : empty('i-hash', t('tag_empty'), t('tag_empty_text'))}`;
  $$('[data-s]').forEach((b) => (b.onclick = () => go(`/tag/${encodeURIComponent(tag)}?sort=${b.dataset.s}`)));
  $('#tfol').onclick = async (e) => { const on = !d.following; try { await api(`/api/tags/${encodeURIComponent(tag)}/follow`, { method: on ? 'POST' : 'DELETE' }); d.following = on; e.target.textContent = t(on ? 'following' : 'follow'); e.target.classList.toggle('primary', !on); toast(t(on ? 'tag_followed' : 'tag_unfollowed', { t: tag })); } catch (err) { toast(errText(err)); } };
});
route(/^\/explore$/, async () => {
  const v = shell(`<header class="topbar"><div class="grow" style="position:relative"><input class="input" id="q" type="search" placeholder="${t('search')}" autocomplete="off" aria-label="${t('search')}" style="min-height:42px;padding-left:40px"><span style="position:absolute;left:12px;top:10px;color:var(--mut)">${ic('i-search')}</span></div></header>
    <div id="results"></div><a class="map-cta" href="#/map"><span>🗺️</span><span class="grow"><b>${t('map_title')}</b><small>${t('map_sub')}</small></span>${ic('i-back')}</a><div id="trend" class="trend-row"></div><div id="grid" class="grid3 explore-grid"></div><div id="sent" class="load-more"><div class="spin"></div></div>`, { wide: true });
  let offset = 0, done = false;
  const load = async () => {
    if (done) return;
    try {
      const r = await api('/api/explore?offset=' + offset);
      $('#grid').insertAdjacentHTML('beforeend', r.posts.map(gridCell).join(''));
      offset = r.next; if (r.next === null) { done = true; $('#sent').innerHTML = offset === null && !$('#grid').children.length ? empty('i-search', t('explore_empty'), t('explore_empty_text')) : ''; }
    } catch { done = true; $('#sent').innerHTML = ''; }
  };
  await load();
  api('/api/tags/trending').then(({ tags }) => { if (tags.length && $('#trend')) $('#trend').innerHTML = `<b>${t('trending')}</b>${tags.slice(0, 12).map((x) => `<a class="chip" href="#/tag/${encodeURIComponent(x.tag)}">#${esc(x.tag)}</a>`).join('')}`; }).catch(() => {});
  const stopInf = infinite($('#sent'), load);
  let tm;
  $('#q').oninput = (e) => {
    clearTimeout(tm); const q = e.target.value.trim();
    $('#grid').hidden = !!q; $('#sent').hidden = !!q; $('#trend').hidden = !!q;
    if (!q) { $('#results').innerHTML = ''; return; }
    tm = setTimeout(async () => {
      try { const { users, tags = [] } = await api('/api/search?q=' + encodeURIComponent(q));
        const tagHtml = tags.map((x) => `<a class="li" href="#/tag/${encodeURIComponent(x.tag)}"><span class="av tag-av">#</span><div class="t"><b>#${esc(x.tag)}</b><small>${t('tag_posts', { n: nf(x.count) })}</small></div></a>`).join('');
        $('#results').innerHTML = users.length || tags.length ? `<div class="list">${q.startsWith('#') ? tagHtml + users.map(userLi).join('') : users.map(userLi).join('') + tagHtml}</div>` : `<p class="center muted pad">${t('no_results')}</p>`; } catch {}
    }, 220);
  };
  return stopInf;
});
function gridCell(p) {
  if (p.locked) return `<a class="cell" href="#/p/${p.id}"><span class="lk">${ic('i-capsule')}</span></a>`;
  const src = p.isVideo ? p.thumb : p.media;
  const st = p.status !== 'ready' ? `<span class="st">${esc(t('status_' + p.status))}</span>` : '';
  return `<a class="cell" href="${p.isVideo && p.status === 'ready' ? '#/spins?start=' + p.id : '#/p/' + p.id}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}${p.isVideo ? ic('i-play', 'ic') : ''}${p.unlockAt ? ic('i-capsule', 'ic') : ''}${st}</a>`;
}
const userLi = (u, extra = '') => `<a class="li" href="#/u/${esc(u.username)}">${av(u, 44)}<div class="t">${nameTag(u)}<small>${esc(u.displayName)}</small></div>${extra}</a>`;

// ---------------------------------------------------------------- REELS
route(/^\/(?:spins|reels)$/, async () => {
  const tab = S.query.get('tab') === 'following' ? 'following' : 'foryou';
  shell(`<div class="reels-top"><button data-tab="following" class="${tab === 'following' ? 'on' : ''}">${t('following')}</button><button data-tab="foryou" class="${tab === 'foryou' ? 'on' : ''}">${t('for_you')}</button></div>
    <div class="reels" id="reels"></div>`, { reels: true });
  $$('.reels-top [data-tab]').forEach((b) => (b.onclick = () => go('/spins?tab=' + b.dataset.tab)));
  const box = $('#reels');
  let offset = 0, done = false, loading = false;
  const start = S.query.get('start');
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      const v = en.target.querySelector('video'); if (!v) continue;
      if (en.isIntersecting && en.intersectionRatio > 0.7) {
        v.preload = 'auto'; reelSound(en.target, false); v.play().then(() => reelSound(en.target, true)).catch(() => { v.muted = true; S.muted = true; v.play().catch(() => {}); });
        const nextV = en.target.nextElementSibling?.querySelector('video'); if (nextV) nextV.preload = 'auto';
        if (en.target === box.lastElementChild?.previousElementSibling || en.target === box.lastElementChild) load();
      } else { v.pause(); reelSound(en.target, false); }
    }
  }, { root: box, threshold: [0, 0.7] });
  const load = async () => {
    if (done || loading) return; loading = true;
    try {
      const r = await api(`/api/reels?tab=${tab}&offset=${offset}${start && !offset ? '&start=' + start : ''}`);
      const items = r.reels.map(reelHTML);
      if (r.ads[0]) items.splice(Math.min(4, items.length), 0, reelAdHTML(r.ads[0]));
      box.insertAdjacentHTML('beforeend', items.join(''));
      $$('.reel:not([data-io])', box).forEach((el) => { el.dataset.io = 1; io.observe(el); bindReel(el); });
      offset = r.next; if (r.next === null) done = true;
      if (!box.children.length) box.innerHTML = `<div class="reel" style="color:#fff">${empty('i-reels', t(tab === 'following' ? 'reels_empty_following' : 'reels_empty'), t('reels_empty_text'), `<a class="btn primary" href="#/create">${t('create_reel')}</a>`).replace('class="empty"', 'class="empty" style="color:#ddd"')}</div>`;
    } catch (e) { toast(errText(e)); done = true; }
    loading = false;
  };
  await load();
  const keys = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); box.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * box.clientHeight, behavior: 'smooth' }); } };
  addEventListener('keydown', keys);
  return () => { io.disconnect(); removeEventListener('keydown', keys); $$('audio', box).forEach((a) => a.pause()); $$('video', box).forEach((v) => { v.pause(); v.removeAttribute('src'); v.load(); }); };
});
// Kring Sounds play along with the spin (the video's own sound only if the creator kept it).
function reelSound(el, play) {
  const v = el.querySelector('video'), a = el.querySelector('audio[data-snd]');
  if (!v) return;
  v.muted = S.muted || (!!a && el.dataset.keep !== '1');
  if (!a) return;
  a.muted = S.muted;
  if (play) { a.play().catch(() => {}); } else a.pause();
}
function reelHTML(p) {
  const u = p.user;
  const snd = p.music?.url;
  // Landscape spins (and any spin on a wide screen) are shown whole on a blurred background instead of being cut off.
  const wide = p.width && p.height && p.width / p.height > 0.8;
  return `<section class="reel ${wide ? 'wide' : ''}" data-reel="${p.id}" ${snd ? `data-keep="${p.music.keep ? 1 : 0}"` : ''} ${p.thumb ? `style="--bgimg:url('${esc(p.thumb)}')"` : ''}>
    <video ${p.edit ? `data-edit='${esc(JSON.stringify(p.edit))}'` : ''} src="${esc(vsrc(p))}" poster="${esc(p.thumb || '')}" playsinline loop preload="metadata" ${S.muted || (snd && !p.music.keep) ? 'muted' : ''}></video>
    ${snd ? `<audio data-snd src="${esc(p.music.url)}" loop preload="none"></audio>` : ''}
    <div class="tap-hint">${ic('i-play')}</div>${ic('i-heart-f', 'pop')}<div class="shade"></div>
    <div class="reel-info">
      <div class="row"><a href="#/u/${esc(u.username)}">${av(u, 34)}</a><a href="#/u/${esc(u.username)}" style="color:#fff">${nameTag(u)}</a>${u.id !== S.me.id && p.follow !== 'accepted' ? followBtn(u.id, p.follow, 'btn').replace('blue', '') : ''}</div>
      ${p.caption ? `<div class="cap">${richText(p.caption)}</div>${trBtn(p.caption)}` : ''}${creditLine(p)}
      ${p.country ? `<div class="small">${flag(p.country, 16)} ${esc(countryName(p.country))}</div>` : ''}
      ${p.music ? musicChip(p.music, 'on-dark') : ''}
    </div>
    <div class="rail">
      <button data-r="mute" aria-label="${t('sound')}">${ic(S.muted ? 'i-mute' : 'i-sound')}</button>
      <button class="${p.liked ? 'on' : ''}" data-a="like" data-id="${p.id}" aria-label="${t('like')}">${ic(p.liked ? 'i-heart-f' : 'i-heart')}<span>${nf(p.likes)}</span></button>
      <button data-a="comments" data-id="${p.id}" aria-label="${t('comments')}">${ic('i-chat')}<span>${nf(p.comments)}</span></button>
      <button class="${p.saved ? 'on' : ''}" data-a="save" data-id="${p.id}" aria-label="${t('save')}">${ic(p.saved ? 'i-save-f' : 'i-save')}</button>
      ${p.canRepost || p.reposted ? `<button class="repost ${p.reposted ? 'on' : ''}" data-a="repost" data-id="${p.id}" aria-label="${t('repost')}">${ic('i-repeat')}<span class="n">${p.reposts ? nf(p.reposts) : ''}</span></button>` : ''}
      <button data-a="share" data-id="${p.id}" aria-label="${t('share')}">${ic('i-send')}</button>
      <button data-a="postmenu" data-id="${p.id}" aria-label="${t('options')}">${ic('i-dots')}</button>
    </div><div class="progress"><i></i></div></section>`;
}
function reelAdHTML(a) {
  return `<section class="reel" data-ad="${a.id}">${a.isVideo ? `<video src="${esc(a.media)}" poster="${esc(a.thumb || '')}" playsinline loop preload="metadata" muted></video>` : `<img src="${esc(a.media)}" alt="">`}
    <span class="reel-ad">${t('sponsored')}</span><div class="shade"></div>
    <div class="reel-info"><b>${esc(a.advertiser)}</b>${a.caption ? `<div class="cap">${esc(a.caption)}</div>` : ''}
    ${a.hasLink ? `<a class="btn primary" href="/ad/${a.id}" target="_blank" rel="noopener sponsored">${esc(a.cta)}</a>` : ''}</div></section>`;
}
function bindReel(el) {
  const v = el.querySelector('video'); if (!v) return;
  const bar = el.querySelector('.progress i');
  let watched = 0, lastT = 0, sent = false, done = false, loops = 0;
  // Watch time, rewatches (loops) and quick skips (under 2 seconds) shape the For you page.
  const report = () => { const id = Number(el.dataset.reel); if (!id || watched < 0.3) return; const skipped = watched < 2 && !done;
    api('/api/views', { method: 'POST', body: { postId: id, ms: Math.round(watched * 1000), completed: done, loops, skipped, duration: Math.round((v.duration || 0) * 1000) } }).catch(() => {}); };
  v.ontimeupdate = () => {
    if (bar && v.duration) bar.style.width = (v.currentTime / v.duration) * 100 + '%';
    if (v.currentTime + 0.5 < lastT && lastT > (v.duration || 0) * 0.8) loops++;
    const d = v.currentTime - lastT; if (d > 0 && d < 1.5) watched += d; lastT = v.currentTime;
    if (!done && v.duration && (v.currentTime / v.duration > 0.9 || watched > v.duration)) { done = true; report(); sent = true; }
  };
  v.onpause = () => report();
  let tm = null;
  el.addEventListener('click', (e) => {
    if (e.target.closest('button,a')) {
      if (e.target.closest('[data-r=mute]')) { S.muted = !S.muted; try { localStorage.setItem('kring-muted', S.muted ? '1' : '0'); } catch {} if (!S.muted) track('sound', { postId: Number(el.dataset.reel) }); $$('.reel').forEach((r) => reelSound(r, !r.querySelector('video')?.paused)); $$('[data-r=mute] use').forEach((u) => u.setAttribute('href', S.muted ? '#i-mute' : '#i-sound')); }
      return;
    }
    if (tm) { clearTimeout(tm); tm = null; heartPop(el); likeOnly(Number(el.dataset.reel)); return; }
    tm = setTimeout(() => { tm = null; const h = el.querySelector('.tap-hint'); if (v.paused) { v.play(); reelSound(el, true); h.classList.remove('show'); } else { v.pause(); reelSound(el, false); h.classList.add('show'); } }, 280);
  });
  el.querySelector('.cap')?.addEventListener('click', (e) => { if (!e.target.closest('a')) { e.stopPropagation(); e.currentTarget.classList.toggle('open'); } });
}

// ---------------------------------------------------------------- POST page
route(/^\/p\/(\d+)$/, async (id) => {
  const v = shell(topbar(t('post')) + '<div id="pp"><div class="spin"></div></div>');
  try {
    const { post } = await api('/api/posts/' + id);
    $('#pp').innerHTML = postCard(post);
    const ap = autoplay(v);
    if (post.status === 'removed' || post.status === 'hidden') $('#pp').insertAdjacentHTML('afterbegin', `<div class="banner">${t('post_removed_banner')}</div>`);
    return ap.stop;
  } catch { $('#pp').innerHTML = empty('i-image', t('not_found'), t('not_found_text')); }
});

// ---------------------------------------------------------------- CREATE
// Daily challenge: one theme per day, to give everyone an easy reason to post something.
const CHALLENGES = [['uitzicht', '🏞️'], ['mijnhuisdier', '🐶'], ['eten', '🍕'], ['outfit', '👟'], ['zonsondergang', '🌅'], ['mijnstad', '🏙️'], ['throwback', '📼'],
  ['skills', '🤹'], ['mijnkamer', '🛋️'], ['sport', '⚽'], ['muziek', '🎧'], ['natuur', '🌿'], ['vrienden', '🫶'], ['slowmo', '🐢']];
const todayChallenge = () => { const w = S.weekChallenge; if (w?.tag) return [w.tag, (CHALLENGES.find((c) => c[0] === w.tag) || [0, '🏆'])[1], true]; return CHALLENGES[Math.floor(Date.now() / 864e5) % CHALLENGES.length]; };
// "Featured today" by the AI Editor: a row of the best posts from real people.
async function loadFeatured(box) {
  if (!box) return;
  let r; try { r = await api('/api/featured'); } catch { return; }
  if (r.challenge?.tag && S.weekChallenge?.tag !== r.challenge.tag) { S.weekChallenge = r.challenge; $('.ch-card')?.remove(); box.insertAdjacentHTML('beforebegin', challengeCard()); }
  if (!r.posts.length) return;
  box.innerHTML = `<div class="feat"><div class="feat-h"><b>⭐ ${t('featured_today')}</b><small class="muted">${t('featured_by')}</small></div><div class="feat-row">${r.posts.map((p) => `<a class="feat-i" href="#/p/${p.id}"><span class="feat-m"><img src="${esc(p.thumb || p.media)}" alt="" loading="lazy">${p.isVideo ? ic('i-play') : ''}</span><span class="feat-u">${av(p.user, 20)}<b>${esc(p.user.username)}</b></span>${p.featuredReason ? `<small>${esc(p.featuredReason)}</small>` : ''}</a>`).join('')}</div></div>`;
}
function challengeCard() {
  if (!S.me) return '';
  const [tag, em, week] = todayChallenge(), first = !S.me.lastPostAt, quiet = Date.now() - (S.me.lastPostAt || 0) > 3 * 864e5;
  if (LS.get('ch_hide') === tag || (!first && !quiet)) return '';
  return `<div class="ch-card"><button class="ch-x" data-chx aria-label="${t('close')}">×</button><span class="ch-em">${em}</span><div class="grow">
    <small>${t(first ? 'ch_first_kicker' : week ? 'ch_week_kicker' : 'ch_kicker')}</small><b>${t('ch_title', { tag: esc(I18N_HAS('ch_' + tag) ? t('ch_' + tag) : '#' + tag) })}</b>
    <span class="muted small">${first ? t('ch_first_text') : t('ch_text')}</span>
    <div class="row" style="gap:8px;margin-top:10px"><a class="btn sm primary" href="#/create?tag=${tag}">📸 ${t('ch_join')}</a><a class="btn sm" href="#/tag/${tag}">#${tag}</a></div></div></div>`;
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-chx]')) { LS.set('ch_hide', todayChallenge()[0]); e.target.closest('.ch-card')?.remove(); } });
route(/^\/create$/, async () => {
  const preAlbum = Number(S.query.get('album')) || null;
  const preTag = (S.query.get('tag') || '').replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 40);
  const draft = { caption: preTag ? ` #${preTag}` : '', kind: S.query.get('moment') ? 'moment' : 'post', file: null, blob: null, isVideo: false, audience: preAlbum ? 'album' : 'public', circleId: null, albumId: preAlbum, country: null, unlockAt: null };
  if (S.chainDraft) { draft.kind = 'moment'; draft.stickers = [...(draft.stickers || []), { type: 'chain', q: S.chainDraft.q, root: S.chainDraft.root, x: 0.5, y: 0.7, scale: 1, rot: 0, style: 0 }]; S.chainDraft = null; }
  shell(topbar(t('new_post')) + `<div id="cv"></div>`);
  const stepPick = () => {
    $('#cv').innerHTML = `<div class="seg" style="margin:14px 16px 0">${['post', 'moment'].map((k) => `<button data-k="${k}" class="${draft.kind === k ? 'on' : ''}">${t('kind_' + k)}</button>`).join('')}</div>
      <label class="picker" id="pick"><input type="file" accept="image/*,video/*" id="file" hidden>
        <span class="big">${ic('i-camera')}</span><b style="font-size:19px">${t('pick_title')}</b><span class="muted">${t(draft.kind === 'moment' ? 'pick_moment' : 'pick_text')}</span><span class="btn primary">${t('pick_btn')}</span></label>
      <div class="feat-chips"><span>${t('after_pick')}</span>${[['i-music', 'add_music'], ['i-flag', 'tab_passport'], ['i-capsule', 'capsule'], ['i-ring', 'circles'], ['i-bot', 'made_with_ai']].map(([i, k]) => `<span class="chip">${ic(i)}${t(k)}</span>`).join('')}</div>`;
    $$('[data-k]').forEach((b) => (b.onclick = () => { draft.kind = b.dataset.k; stepPick(); }));
    const inp = $('#file'), pick = $('#pick');
    inp.onchange = () => inp.files[0] && choose(inp.files[0]);
    pick.ondragover = (e) => { e.preventDefault(); pick.classList.add('drag'); };
    pick.ondragleave = () => pick.classList.remove('drag');
    pick.ondrop = (e) => { e.preventDefault(); pick.classList.remove('drag'); e.dataTransfer.files[0] && choose(e.dataTransfer.files[0]); };
    if (S.pendingFile) { const f = S.pendingFile; S.pendingFile = null; choose(f); }
    api('/api/me/duos').then((r) => { S.myDuos = r.duos.filter((d) => d.status === 'active'); }).catch(() => {});
  };
  const choose = async (f) => {
    if (!/^(image|video)\//.test(f.type)) return toast(t('err_bad_image'));
    draft.isVideo = f.type.startsWith('video/');
    if (draft.isVideo && f.size > (S.me.plus ? 95 : 60) * 1024 * 1024) return toast(t('err_file_too_big'));
    draft.file = f; draft.meta = null;
    if (draft.isVideo) {
      toast(t('processing'));
      try { draft.meta = await videoMeta(f); } catch { return toast(t('err_bad_video')); }
      if (draft.meta.duration > (S.me.plus ? 180 : 90) + 1) return toast(t('err_video_too_long'));
    } else {
      try { draft.blob = await shrink(f, 2048); } catch { return toast(t('err_bad_image')); }
    }
    stepDetails();
  };
  const optRow = (k, icon, title, value) => `<button class="opt-row" data-o="${k}"><span class="ic">${ic(icon)}</span><span class="grow"><b>${title}</b><small>${value}</small></span>${ic('i-back', 'i')}</button>`;
  const stepDetails = () => {
    const url = URL.createObjectURL(draft.blob || draft.file);
    const audLabel = draft.audience === 'circle' ? (S.circles?.find((c) => c.id === draft.circleId)?.name || '') : draft.audience === 'album' ? (S.albumsCache?.find((a) => a.id === draft.albumId)?.title || t('aud_album')) : t('aud_' + draft.audience);
    draft.stickers = draft.stickers || []; draft.tags = draft.tags || [];
    const ar = draft.isVideo ? (draft.meta ? draft.meta.width + '/' + draft.meta.height : '9/16') : draft.dims ? draft.dims : '1/1';
    $('#cv').innerHTML = `<div class="seg kind-seg" style="margin:12px 16px 0">${['post', 'moment'].map((k) => `<button data-kind="${k}" class="${draft.kind === k ? 'on' : ''}">${t('kind_' + k)}</button>`).join('')}</div>
      <div class="preview"><div class="stk-frame edit" id="frame" style="aspect-ratio:${ar};width:min(100%, calc(70vh * ${arNum(ar)}))">${draft.isVideo ? `<video ${draft.edit ? `data-edit='${esc(JSON.stringify(draft.edit))}'` : ''} src="${url}" playsinline muted autoplay loop></video>` : `<img style="filter:${FILTERS[draft.filter || 'none']}" src="${url}" alt="">`}
        ${draft.stickers.map((st, i) => stickerHTML(st, i, { edit: true })).join('')}</div>
        ${draft.kind === 'moment' ? `<div class="stk-tools"><button class="stk-add" id="txtadd">Aa</button><button class="stk-add" id="drawbtn" aria-label="${t('draw')}">✎</button><button class="stk-add" id="stkadd">${ic('i-smile')} ${t('stickers')}</button></div>` : ''}
        ${!draft.isVideo && CAN_FILTER ? `<div class="flt-strip">${Object.entries(FILTERS).map(([k, f]) => `<button data-flt="${k}" class="${(draft.filter || 'none') === k ? 'on' : ''}"><img src="${url}" alt="" style="filter:${f}"><span>${t('flt_' + k)}</span></button>`).join('')}</div>` : ''}</div>
      <div class="pad" style="padding-top:4px"><textarea class="input" id="cap" maxlength="2200" placeholder="${t(draft.kind === 'moment' ? 'cap_moment' : 'cap_placeholder')}">${esc(draft.caption || '')}</textarea>
      <div class="small muted" style="text-align:end" id="capn">0/2200</div></div>
      ${draft.kind === 'post' ? optRow('aud', draft.audience === 'public' ? 'i-globe' : draft.audience === 'followers' ? 'i-users' : draft.audience === 'album' ? 'i-album' : 'i-ring', t('audience'), esc(audLabel)) : ''}
      ${draft.kind === 'moment' ? `<label class="opt-row"><span class="ic">${ic('i-eye')}</span><span class="grow"><b>${t('view_once')}</b><small>${t('view_once_hint')}</small></span><span class="switch"><input type="checkbox" id="vonce" ${draft.viewOnce ? 'checked' : ''}><i></i></span></label>` : ''}
      ${draft.kind === 'post' && S.myDuos?.length ? `<label class="opt-row"><span class="ic">${ic('i-users')}</span><span class="grow"><b>${t('post_as_duo')}</b><small>${t('post_as_duo_hint')}</small></span><select class="input" id="duosel" style="width:auto"><option value="">—</option>${S.myDuos.map((d) => `<option value="${d.id}" ${draft.duoId === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>` : ''}
      ${optRow('tags', 'i-at', t('tag_people'), draft.tags.length ? esc(draft.tags.map((x) => '@' + x).join(', ')) : t('tag_people_hint'))}
      ${optRow('country', 'i-flag', t('passport_add'), draft.country ? `${flag(draft.country, 16)} ${esc(countryName(draft.country))}` : t('passport_hint'))}
      ${draft.kind === 'post' ? optRow('capsule', 'i-capsule', t('capsule'), draft.unlockAt ? t('capsule_opens', { date: dateStr(draft.unlockAt) }) : t('capsule_hint')) : ''}
      ${draft.isVideo && draft.kind === 'post' ? optRow('spinedit', 'i-reels', t('spin_edit'), draft.edit ? t('spin_edited', { s: (((draft.edit.end || draft.meta?.duration || 0) - draft.edit.start) / draft.edit.speed).toFixed(1), x: draft.edit.speed }) : t('spin_edit_hint')) : ''}
      ${optRow('music', 'i-music', t('add_music'), draft.music ? esc(draft.music.title + (draft.music.artist ? ' · ' + draft.music.artist : '')) : t(draft.isVideo ? 'add_music_hint_video' : 'add_music_hint'))}
      <label class="opt-row"><span class="ic">${ic('i-bot')}</span><span class="grow"><b>${t('made_with_ai')}</b><small>${t('made_with_ai_hint')}</small></span><span class="switch"><input type="checkbox" id="aigen" ${draft.aiGenerated ? 'checked' : ''}><i></i></span></label>
      <div class="pad"><div class="bar" id="bar" hidden><i></i></div><button class="btn primary block" id="share">${t(draft.kind === 'moment' ? 'share_moment' : draft.isVideo ? 'share_reel' : 'share')}</button>
      <button class="btn block" id="chg" style="margin-top:8px">${t('change_media')}</button></div>`;
    const cap = $('#cap'); cap.oninput = () => { draft.caption = cap.value; $('#capn').textContent = cap.value.length + '/2200'; }; cap.oninput();
    $('#chg').onclick = () => { draft.file = draft.blob = null; draft.stickers = []; stepPick(); };
    $$('[data-kind]').forEach((b) => (b.onclick = () => { draft.kind = b.dataset.kind; if (draft.kind === 'moment') draft.audience = 'followers'; else draft.audience = draft.albumId ? 'album' : 'public'; stepDetails(); }));
    if (!draft.isVideo && !draft.dims) { const im = new Image(); im.onload = () => { draft.dims = im.naturalWidth + '/' + im.naturalHeight; $('#frame').style.aspectRatio = draft.dims; $('#frame').style.width = `min(100%, calc(70vh * ${arNum(draft.dims)}))`; }; im.src = url; }
    $('#vonce')?.addEventListener('change', (e) => { draft.viewOnce = e.target.checked; });
    $('#duosel')?.addEventListener('change', (e) => { draft.duoId = Number(e.target.value) || null; });
    $('#txtadd')?.addEventListener('click', () => textEditor({}, (st) => { if (st) { draft.stickers.push({ ...st, type: 'text', x: 0.5, y: 0.4, rot: 0, style: 0 }); stepDetails(); } }));
    $('#drawbtn')?.addEventListener('click', () => drawMode($('#frame'), draft, () => stepDetails()));
    $$('[data-flt]').forEach((b) => (b.onclick = () => { draft.filter = b.dataset.flt; stepDetails(); }));
    $('#stkadd')?.addEventListener('click', () => stickerTray((st) => { const busy = draft.stickers.filter((x) => ['poll', 'ask', 'slider', 'countdown'].includes(x.type)).length; draft.stickers.push({ x: 0.5, y: 0.45, scale: 1, rot: 0, style: 0, ...st }); if (['poll', 'ask', 'slider', 'countdown'].includes(st.type)) draft.stickers.at(-1).y = [0.62, 0.4, 0.8, 0.25][busy % 4]; stepDetails(); }));
    bindStickerEditor($('#frame'), draft.stickers, () => stepDetails());
    $('#aigen').onchange = (e) => { draft.aiGenerated = e.target.checked; };
    $$('[data-o]').forEach((b) => (b.onclick = () => ({ tags: () => tagSheet(draft.tags, (list) => { draft.tags = list; stepDetails(); }), aud: audienceSheet, country: () => countrySheet((c) => { draft.country = c; stepDetails(); }, !!draft.country), capsule: capsuleSheet,
      spinedit: () => spinEditor(url, draft.meta, draft.edit, (ed) => { draft.edit = ed; stepDetails(); }),
      music: () => musicSheet({ sounds: true, video: draft.isVideo, current: draft.music, keepOriginal: draft.keepOriginal }, (m, keep) => { draft.music = m; draft.keepOriginal = keep; stepDetails(); }) })[b.dataset.o]()));
    $('#share').onclick = submit;
  };
  const audienceSheet = async () => {
    try { S.circles = (await api('/api/circles')).circles; S.albumsCache = (await api('/api/albums')).albums; } catch {}
    const opt = (k, icon, label, sub, extra = '') => `<button class="opt-row" data-aud="${k}" ${extra}><span class="ic">${ic(icon)}</span><span class="grow"><b>${esc(label)}</b><small>${esc(sub)}</small></span>${(draft.audience === k && !extra) || (extra && extra.includes(`"${draft.circleId}"`) && draft.audience === 'circle') || (extra && extra.includes(`"${draft.albumId}"`) && draft.audience === 'album') ? ic('i-check') : ''}</button>`;
    const b = openSheet(`<h3>${t('audience')}</h3>
      ${opt('public', 'i-globe', t('aud_public'), t('aud_public_sub'))}${opt('followers', 'i-users', t('aud_followers'), t('aud_followers_sub'))}
      <div class="sect">${t('circles')}</div>${(S.circles || []).map((c) => opt('circle', 'i-ring', c.name, t('n_people', { n: c.members.length }), `data-cid="${c.id}"`)).join('') || `<p class="muted small pad" style="padding-top:0">${t('no_circles')}</p>`}
      <div class="sect">${t('albums')}</div>${(S.albumsCache || []).map((a) => opt('album', 'i-album', a.title, t('n_members', { n: a.members }), `data-alb="${a.id}"`)).join('') || `<p class="muted small pad" style="padding-top:0">${t('no_albums')}</p>`}
      <div class="pad"><a class="btn block" href="#/settings/circles">${t('manage_circles')}</a></div>`);
    b.onclick = (e) => {
      const o = e.target.closest('[data-aud]'); if (!o) return;
      draft.audience = o.dataset.aud; draft.circleId = Number(o.dataset.cid) || null; draft.albumId = Number(o.dataset.alb) || null;
      closeSheet(); stepDetails();
    };
  };
  const capsuleSheet = () => {
    const min = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const b = openSheet(`<h3>${t('capsule')}</h3><div class="body"><p class="muted center" style="margin-top:0">${t('capsule_text')}</p>
      <label class="field"><span>${t('capsule_date')}</span><input class="input" type="date" id="cd" min="${min}" value="${draft.unlockAt ? new Date(draft.unlockAt).toISOString().slice(0, 10) : ''}"></label>
      <button class="btn primary block" id="cok">${t('save_btn')}</button><div style="height:8px"></div><button class="btn block" id="coff">${t('capsule_off')}</button></div>`);
    b.querySelector('#cok').onclick = () => { const v = $('#cd').value; if (v) { const [y, m, d] = v.split('-').map(Number); draft.unlockAt = new Date(y, m - 1, d, 9, 0).getTime(); } closeSheet(); stepDetails(); };
    b.querySelector('#coff').onclick = () => { draft.unlockAt = null; closeSheet(); stepDetails(); };
  };
  const submit = async () => {
    const btn = $('#share'); btn.disabled = true; $('#bar').hidden = false;
    const fd = new FormData();
    fd.append('caption', draft.caption || ''); fd.append('kind', draft.kind);
    if (draft.kind === 'moment' && draft.stickers?.length) fd.append('stickers', JSON.stringify(draft.stickers));
    if (draft.tags?.length) fd.append('tags', JSON.stringify(draft.tags));
    if (draft.kind === 'moment' && draft.viewOnce) fd.append('viewOnce', '1');
    if (draft.kind === 'post' && draft.duoId) fd.append('duoId', draft.duoId);
    fd.append('audience', draft.kind === 'moment' ? 'followers' : draft.audience);
    if (draft.circleId) fd.append('circleId', draft.circleId); if (draft.albumId) fd.append('albumId', draft.albumId);
    if (draft.country) fd.append('country', draft.country); if (draft.unlockAt && draft.kind === 'post') fd.append('unlockAt', draft.unlockAt);
    if (draft.music) fd.append('music', JSON.stringify(draft.music)); if (draft.keepOriginal) fd.append('keepOriginal', '1'); if (draft.aiGenerated) fd.append('aiGenerated', '1');
    if (!draft.isVideo && draft.filter && draft.filter !== 'none') { try { draft.blob = await bakeFilter(draft.blob, FILTERS[draft.filter]); draft.filter = 'none'; } catch {} }
    fd.append('file', draft.blob || draft.file, draft.isVideo ? draft.file.name : 'photo.jpg');
    if (draft.isVideo && draft.meta) {
      if (draft.edit) fd.append('edit', JSON.stringify(draft.edit));
      fd.append('duration', draft.meta.duration); fd.append('width', draft.meta.width); fd.append('height', draft.meta.height);
      if (draft.meta.thumb) fd.append('thumb', draft.meta.thumb, 'thumb.jpg');
      for (const fr of draft.meta.frames) fd.append('frames', fr, 'frame.jpg');
    } else { const fr = await frameOf(draft.blob); if (fr) fd.append('frames', fr, 'frame.jpg'); }
    try {
      const r = await upload('/api/posts', fd, (f) => { $('#bar i').style.width = Math.round(f * 100) + '%'; btn.textContent = f < 1 ? t('uploading', { p: Math.round(f * 100) }) : t('processing'); });
      toast(r.post.status === 'hidden' ? t('post_hidden_toast') : t('posted_toast'));
      go(draft.albumId ? '/albums/' + draft.albumId : draft.kind === 'moment' ? '/' : '/u/' + S.me.username);
    } catch (e) { toast(errText(e)); btn.disabled = false; btn.textContent = t('share'); $('#bar').hidden = true; }
  };
  stepPick();
});
const arNum = (ar) => { const [w, h] = String(ar).split('/').map(Number); return w > 0 && h > 0 ? Math.round((w / h) * 1000) / 1000 : 1; };
// ---------- story tools: colours, filters, drawing ----------
const STK_COLORS = ['#ffffff', '#101014', '#ff3d5a', '#ff7a1a', '#ffd60a', '#22c55e', '#14d9c4', '#1d9bf0', '#5b5bff', '#a855f7', '#f472b6', '#8a5a3c'];
// ---------------------------------------------------------------- text editor for stories/posts (like the big apps)
// Full-screen: type on the photo, pick a font, colour, background, alignment and size. Tap a text sticker to edit it again.
const TXT_FONTS = ['classic', 'modern', 'neon', 'type', 'serif', 'strong', 'hand'];
const onColor = (hex) => { const n = parseInt(String(hex).slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#101014' : '#ffffff'; };
function stxHTML(s) {
  const c = s.color || '#ffffff', bg = Number(s.bg) || 0;
  return `<span class="stx f-${TXT_FONTS.includes(s.font) ? s.font : 'classic'} bg${bg} al-${['l', 'c', 'r'].includes(s.align) ? s.align : 'c'}" style="--c:${esc(c)};--on:${onColor(c)}">${esc(s.text || '').replace(/\n/g, '<br>')}</span>`;
}
function textEditor(init, onDone) {
  const st = { text: '', color: '#ffffff', font: 'classic', bg: 0, align: 'c', scale: 1.2, ...init };
  const box = document.createElement('div'); box.className = 'txe';
  box.innerHTML = `<div class="txe-top"><button class="txe-b" data-x="align" aria-label="${t('txt_align')}"></button><button class="txe-b" data-x="bg" aria-label="${t('txt_bg')}"><b>A</b></button><span class="grow"></span><button class="txe-done" data-x="done">${t('done')}</button></div>
    <div class="txe-mid"><input type="range" class="txe-size" min="0.6" max="2.5" step="0.05" value="${st.scale}" aria-label="${t('txt_size')}"><div class="txe-stage"><div class="txe-prev" contenteditable="true" spellcheck="false" enterkeyhint="done"></div></div></div>
    <div class="txe-bottom"><div class="txe-fonts">${TXT_FONTS.map((f) => `<button data-font="${f}" class="f-${f}">${t('font_' + f)}</button>`).join('')}</div>
      <div class="txe-cols">${STK_COLORS.map((c) => `<button data-col="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>`;
  document.body.appendChild(box);
  const prev = box.querySelector('.txe-prev');
  prev.innerText = st.text;
  const paint = () => {
    prev.className = `txe-prev stx f-${st.font} bg${st.bg} al-${st.align}`;
    prev.style.setProperty('--c', st.color); prev.style.setProperty('--on', onColor(st.color)); prev.style.fontSize = (22 * st.scale * 1.15) + 'px';
    box.querySelector('[data-x=align]').innerHTML = { l: '⯇≡', c: '≡', r: '≡⯈' }[st.align];
    box.querySelector('[data-x=bg]').className = 'txe-b bgm' + st.bg;
    box.querySelectorAll('[data-font]').forEach((b) => b.classList.toggle('on', b.dataset.font === st.font));
    box.querySelectorAll('[data-col]').forEach((b) => b.classList.toggle('on', b.dataset.col === st.color));
  };
  paint(); requestAnimationFrame(() => { prev.focus(); const r = document.createRange(); r.selectNodeContents(prev); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); });
  prev.addEventListener('input', () => { if (prev.textContent.length > 200) prev.innerText = raw().slice(0, 200); });
  box.querySelector('.txe-size').oninput = (e) => { st.scale = Number(e.target.value); paint(); };
  const raw = () => { prev.style.textTransform = 'none'; const x = prev.innerText; prev.style.textTransform = ''; return x; }; // innerText follows CSS uppercase
  const finish = () => { st.text = raw().replace(/\n{3,}/g, '\n\n').trim().slice(0, 200); box.remove(); onDone(st.text ? st : null); };
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) { if (e.target === box || e.target.classList.contains('txe-stage')) finish(); return; }
    e.preventDefault();
    if (b.dataset.x === 'done') return finish();
    if (b.dataset.x === 'align') st.align = { c: 'l', l: 'r', r: 'c' }[st.align];
    if (b.dataset.x === 'bg') st.bg = (st.bg + 1) % 3;
    if (b.dataset.font) { st.font = b.dataset.font; }
    if (b.dataset.col) st.color = b.dataset.col;
    paint(); prev.focus();
  };
  box.querySelectorAll('button').forEach((b) => b.addEventListener('pointerdown', (e) => e.preventDefault())); // keep the keyboard open
}

// Kring's own looks, named after European places and moods.
const FILTERS = { none: 'none', noord: 'saturate(.8) contrast(1.05) brightness(1.05) hue-rotate(-8deg)', zomer: 'saturate(1.35) contrast(1.05) sepia(.12) brightness(1.05)', gracht: 'contrast(1.1) saturate(1.1) hue-rotate(8deg)', retro: 'sepia(.4) contrast(.95) saturate(1.2) brightness(1.03)', mist: 'contrast(.85) brightness(1.12) saturate(.75)', nacht: 'contrast(1.2) brightness(.9) saturate(1.1) hue-rotate(-15deg)', zw: 'grayscale(1) contrast(1.15)' };
const CAN_FILTER = (() => { try { return typeof document.createElement('canvas').getContext('2d').filter === 'string'; } catch { return false; } })();
async function bakeFilter(blob, filter) {
  const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d'); x.filter = filter; x.drawImage(bmp, 0, 0);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('bake'))), 'image/jpeg', 0.9));
}
// Draw on a story with your finger: strokes are saved as lines (not pixels), so they stay sharp.
function drawMode(frame, draft, done) {
  if (!frame) return;
  const existing = draft.stickers.find((x) => x.type === 'draw');
  const paths = existing ? existing.paths.map((p) => ({ ...p, pts: [...p.pts] })) : [];
  let color = '#ffffff', width = 10, cur = null;
  const layer = document.createElement('div'); layer.className = 'draw-layer';
  layer.innerHTML = `<svg viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg><div class="draw-bar"><div class="colors">${STK_COLORS.map((c) => `<button type="button" data-dc="${c}" class="${c === color ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>
    <input type="range" min="3" max="30" value="${width}" id="dw" aria-label="${t('draw_size')}"><button class="btn sm" id="dundo">${t('cover_undo')}</button><button class="btn sm primary" id="ddone">${t('done')}</button></div>`;
  frame.appendChild(layer);
  const svg = layer.querySelector('svg');
  const paint = () => { svg.innerHTML = paths.concat(cur ? [cur] : []).map((p) => `<polyline points="${p.pts.map((q) => q.join(',')).join(' ')}" fill="none" stroke="${p.c}" stroke-width="${p.w}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`).join(''); };
  const pt = (e) => { const r = svg.getBoundingClientRect(); return [Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 1000), Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * 1000)]; };
  svg.addEventListener('pointerdown', (e) => { e.preventDefault(); svg.setPointerCapture(e.pointerId); cur = { c: color, w: width, pts: [pt(e)] }; });
  svg.addEventListener('pointermove', (e) => { if (!cur || cur.pts.length >= 300) return; const q = pt(e), last = cur.pts[cur.pts.length - 1]; if (Math.abs(q[0] - last[0]) + Math.abs(q[1] - last[1]) > 4) { cur.pts.push(q); paint(); } });
  svg.addEventListener('pointerup', () => { if (cur && cur.pts.length >= 2 && paths.length < 30) paths.push(cur); cur = null; paint(); });
  layer.querySelector('.colors').onclick = (e) => { const b = e.target.closest('[data-dc]'); if (!b) return; color = b.dataset.dc; layer.querySelectorAll('[data-dc]').forEach((x) => x.classList.toggle('on', x === b)); };
  layer.querySelector('#dw').oninput = (e) => { width = Number(e.target.value); };
  layer.querySelector('#dundo').onclick = () => { paths.pop(); paint(); };
  layer.querySelector('#ddone').onclick = () => {
    draft.stickers = draft.stickers.filter((x) => x.type !== 'draw');
    if (paths.length) draft.stickers.unshift({ type: 'draw', paths, x: 0.5, y: 0.5, scale: 1, rot: 0, style: 0 });
    layer.remove(); done();
  };
  paint();
}
// Drag stickers around; tap to change the style; × to remove.
function bindStickerEditor(frame, list, rerender) {
  if (!frame) return;
  frame.querySelectorAll('[data-stk]').forEach((el) => {
    const i = Number(el.dataset.stk); let start = null, moved = false;
    if (list[i]?.type === 'draw') return; // drawings cover the whole photo and stay put
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-stkx]')) return; e.preventDefault(); el.setPointerCapture(e.pointerId); start = { x: e.clientX, y: e.clientY, sx: list[i].x, sy: list[i].y }; moved = false; });
    el.addEventListener('pointermove', (e) => {
      if (!start) return; const r = frame.getBoundingClientRect();
      const dx = (e.clientX - start.x) / r.width, dy = (e.clientY - start.y) / r.height;
      if (Math.abs(dx) + Math.abs(dy) > 0.01) moved = true;
      list[i].x = Math.max(0.05, Math.min(0.95, start.sx + dx)); list[i].y = Math.max(0.05, Math.min(0.95, start.sy + dy));
      el.style.left = list[i].x * 100 + '%'; el.style.top = list[i].y * 100 + '%';
    });
    el.addEventListener('pointerup', () => { if (start && !moved && list[i].type === 'text') { const cur = list[i]; textEditor({ ...cur, font: cur.font || 'classic' }, (st) => { if (st) Object.assign(cur, st, { style: 0 }); else list.splice(list.indexOf(cur), 1); rerender(); }); } else if (start && !moved && list[i].type !== 'poll') { list[i].style = ((list[i].style || 0) + 1) % 5; rerender(); } start = null; });
    el.addEventListener('wheel', (e) => { e.preventDefault(); list[i].scale = Math.max(0.5, Math.min(2.5, (list[i].scale || 1) * (e.deltaY < 0 ? 1.1 : 0.9))); el.style.transform = `translate(-50%,-50%) rotate(${list[i].rot || 0}deg) scale(${list[i].scale})`; }, { passive: false });
  });
  frame.querySelectorAll('[data-stkx]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); list.splice(Number(b.dataset.stkx), 1); rerender(); }));
  // pinch to resize the last touched sticker
  let pinch = null, target = null;
  frame.addEventListener('touchstart', (e) => { const el = e.target.closest('[data-stk]'); if (el) target = Number(el.dataset.stk); if (e.touches.length === 2 && target !== null) pinch = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), s: list[target].scale || 1 }; }, { passive: true });
  frame.addEventListener('touchmove', (e) => { if (!pinch || e.touches.length !== 2) return; const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); list[target].scale = Math.max(0.5, Math.min(2.5, pinch.s * d / pinch.d)); const el = frame.querySelector(`[data-stk="${target}"]`); if (el) el.style.transform = `translate(-50%,-50%) rotate(${list[target].rot || 0}deg) scale(${list[target].scale})`; }, { passive: true });
  frame.addEventListener('touchend', () => { pinch = null; });
}
const getPosition = () => new Promise((res, rej) => { if (!navigator.geolocation) return rej(new Error('no_geo')); navigator.geolocation.getCurrentPosition((p) => res(p.coords), rej, { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }); });
function stickerTray(onAdd) {
  const b = openSheet(`<h3>${t('stickers')}</h3><div class="body"><div class="stk-tray">
    ${[['location', 'i-pin'], ['weather', 'i-sun'], ['time', 'i-clock'], ['mention', 'i-at'], ['hashtag', 'i-hash'], ['poll', 'i-poll'], ['chain', 'i-repeat'], ['ask', 'i-send'], ['slider', 'i-heart'], ['countdown', 'i-clock'], ['text', 'i-text']].map(([k, i]) => `<button data-st="${k}">${ic(i)}<span>${t('stk_' + k)}</span></button>`).join('')}</div>
    <div class="emoji-row">${['😍', '🔥', '😂', '🥳', '❤️', '✨', '🌍', '🇪🇺', '📍', '🎉', '😎', '🙌'].map((e) => `<button data-emo="${e}">${e}</button>`).join('')}</div></div>`);
  const ask = (title, fields, cb) => {
    const s2 = openSheet(`<h3>${title}</h3><div class="body">${fields.map((f, i) => `<input class="input" id="sf${i}" maxlength="${f.max || 60}" placeholder="${esc(f.ph)}" style="margin-bottom:8px">`).join('')}<button class="btn primary block" id="sfok">${t('add')}</button></div>`);
    s2.querySelector('#sf0')?.focus();
    s2.querySelector('#sfok').onclick = () => { const vals = fields.map((_, i) => $('#sf' + i).value.trim()); closeSheet(); cb(vals); };
  };
  b.onclick = async (e) => {
    const em = e.target.closest('[data-emo]'); if (em) { closeSheet(); return onAdd({ type: 'emoji', text: em.dataset.emo }); }
    const k = e.target.closest('[data-st]')?.dataset.st; if (!k) return;
    if (k === 'time') { closeSheet(); return onAdd({ type: 'time', text: new Date().toLocaleTimeString(S.lang, { hour: '2-digit', minute: '2-digit' }) }); }
    if (k === 'text') { closeSheet(); return textEditor({}, (st) => st && onAdd({ ...st, type: 'text' })); }
    if (k === 'hashtag') return ask(t('stk_hashtag'), [{ ph: '#zomer', max: 40 }], ([v]) => v && onAdd({ type: 'hashtag', text: v.replace(/^#+/, '') }));
    if (k === 'poll') return ask(t('stk_poll'), [{ ph: t('poll_q'), max: 80 }, { ph: t('poll_yes'), max: 30 }, { ph: t('poll_no'), max: 30 }], ([q, a, c]) => q && onAdd({ type: 'poll', q, options: [a || t('poll_yes'), c || t('poll_no')], x: 0.5, y: 0.6 }));
    if (k === 'chain') return ask(t('stk_chain'), [{ ph: t('chain_ph'), max: 60 }], ([q]) => q && onAdd({ type: 'chain', q, x: 0.5, y: 0.7 }));
    if (k === 'ask') return ask(t('stk_ask'), [{ ph: t('ask_default'), max: 80 }], ([q]) => onAdd({ type: 'ask', q: q || t('ask_default'), x: 0.5, y: 0.6 }));
    if (k === 'slider') return ask(t('stk_slider'), [{ ph: t('slider_q'), max: 60 }, { ph: '😍', max: 4 }], ([q, em]) => q && onAdd({ type: 'slider', q, emoji: em || '😍', x: 0.5, y: 0.62 }));
    if (k === 'countdown') {
      const min = new Date(Date.now() + 36e5); const local = new Date(min.getTime() - min.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
      const s2 = openSheet(`<h3>${t('stk_countdown')}</h3><div class="body"><input class="input" id="cdq" maxlength="50" placeholder="${t('cd_title_ph')}" style="margin-bottom:8px"><input class="input" type="datetime-local" id="cdt" min="${local}" value="${local}"><div style="height:8px"></div><button class="btn primary block" id="cdok">${t('add')}</button></div>`);
      s2.querySelector('#cdq').focus();
      s2.querySelector('#cdok').onclick = () => { const q = $('#cdq').value.trim(), at = new Date($('#cdt').value).getTime(); if (!q || !(at > Date.now())) return toast(t('cd_invalid')); closeSheet(); onAdd({ type: 'countdown', q, at, x: 0.5, y: 0.62 }); };
      return;
    }
    if (k === 'mention') return tagSheet([], (list) => { closeSheet(); if (list[0]) onAdd({ type: 'mention', text: list[0] }); }, { single: true });
    if (k === 'location' || k === 'weather') return placeSheet(k, onAdd);
  };
}
function placeSheet(kind, onAdd) {
  const b = openSheet(`<h3>${t(kind === 'weather' ? 'stk_weather' : 'stk_location')}</h3><div class="body">
    <button class="btn block primary" id="here">${ic('i-pin')} ${t('use_my_location')}</button>
    <p class="muted small center">${t('or')}</p><input class="input" id="pq" type="search" placeholder="${t('search_place')}" autocomplete="off"><div class="list" id="pl" style="margin:8px -16px"></div>
    <p class="hint">${t('location_privacy')}</p></div>`);
  const add = (place, weather) => { closeSheet(); if (kind === 'weather') { if (!weather) return toast(t('weather_unavailable')); onAdd({ type: 'weather', temp: weather.temp, code: weather.code, place: place?.name || '' }); } else { const name = place?.name || place?.region; if (!name) return toast(t('location_denied')); onAdd({ type: 'location', text: name, country: place.country }); } };
  b.querySelector('#here').onclick = async () => {
    b.querySelector('#here').disabled = true;
    try { const c = await getPosition(); const r = await api(`/api/geo/here?lat=${c.latitude}&lon=${c.longitude}`); add(r.place || { name: '' }, r.weather); }
    catch { toast(t('location_denied')); b.querySelector('#here').disabled = false; }
  };
  let tm; b.querySelector('#pq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(async () => {
    const q = e.target.value.trim(); if (q.length < 2) return ($('#pl').innerHTML = '');
    try { const { places } = await api('/api/geo/search?q=' + encodeURIComponent(q)); $('#pl').innerHTML = places.map((p, i) => `<button class="li" style="width:100%;text-align:left" data-pi="${i}">${p.country ? flag(p.country, 20) : ic('i-pin')}<div class="t"><b>${esc(p.name)}</b><small>${esc([p.region, countryName(p.country)].filter(Boolean).join(', '))}</small></div></button>`).join('');
      $('#pl').onclick = async (ev) => { const x = ev.target.closest('[data-pi]'); if (!x) return; const p = places[Number(x.dataset.pi)]; let w = null; if (kind === 'weather') { try { w = (await api(`/api/geo/weather?lat=${p.lat}&lon=${p.lon}`)).weather; } catch {} } add(p, w); };
    } catch {}
  }, 300); };
}
// Pick people to tag (only people who allow it can be picked).
function tagSheet(current, onDone, { single = false } = {}) {
  const sel = [...current];
  const b = openSheet(`<h3>${t(single ? 'stk_mention' : 'tag_people')}</h3><div class="body"><input class="input" id="tq" type="search" placeholder="${t('search_users')}" autocomplete="off" autocapitalize="off">
    <div class="chips" id="tsel" style="margin-top:8px"></div><div class="list" id="tl" style="margin:4px -16px"></div>${single ? '' : `<button class="btn primary block" id="tok">${t('done')}</button>`}</div>`);
  const drawSel = () => { $('#tsel').innerHTML = sel.map((u) => `<button class="chip" data-un="${esc(u)}">@${esc(u)} ×</button>`).join(''); };
  drawSel();
  let tm; b.querySelector('#tq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(async () => {
    const q = e.target.value.trim(); if (!q) return ($('#tl').innerHTML = '');
    try { const { users } = await api('/api/tag-search?q=' + encodeURIComponent(q)); $('#tl').innerHTML = users.map((u) => `<button class="li" style="width:100%;text-align:left" data-tu="${esc(u.username)}" ${u.canTag ? '' : 'disabled'}>${av(u, 34)}<div class="t">${nameTag(u)}<small>${u.canTag ? esc(u.displayName) : t('cannot_tag')}</small></div></button>`).join(''); } catch {}
  }, 250); };
  b.onclick = (e) => {
    const u = e.target.closest('[data-tu]'); if (u && !u.disabled) { if (single) return onDone([u.dataset.tu]); if (!sel.includes(u.dataset.tu) && sel.length < 20) sel.push(u.dataset.tu); drawSel(); }
    const x = e.target.closest('[data-un]'); if (x) { sel.splice(sel.indexOf(x.dataset.un), 1); drawSel(); }
    if (e.target.closest('#tok')) { closeSheet(); onDone(sel); }
  };
}
// Crop & position: drag the photo inside the frame, zoom with the slider or mouse wheel.
function cropImage(file, { shape = 'circle', outW = 400, outH = 400 } = {}) {
  return new Promise(async (resolve) => {
    let blob; try { blob = await shrink(file, 2400); } catch { blob = file; }
    const img = new Image(); img.src = URL.createObjectURL(blob);
    try { await img.decode(); } catch { toast(t('err_bad_image')); return resolve(null); }
    const fw = Math.min(340, innerWidth - 48), fh = Math.round(fw * outH / outW);
    const b = openSheet(`<h3>${t(shape === 'circle' ? 'crop_photo' : 'crop_banner')}</h3><div class="body">
      <div class="crop" id="crop" style="width:${fw}px;height:${fh}px"><img id="ci" src="${img.src}" alt="" draggable="false"><div class="crop-mask ${shape === 'circle' ? 'circle' : 'wide'}"></div></div>
      <p class="muted small center">${t('crop_hint')}</p>
      <label class="row" style="margin:6px 0 14px">${ic('i-search')}<input type="range" id="cz" min="1" max="4" step="0.01" value="1" class="grow" aria-label="${t('zoom')}"></label>
      <button class="btn primary block" id="cok">${t('use_photo')}</button></div>`, { onClose: () => resolve(null) });
    const el = b.querySelector('#ci'), box = b.querySelector('#crop'), zoomIn = b.querySelector('#cz');
    const base = Math.max(fw / img.naturalWidth, fh / img.naturalHeight);
    let z = 1, ox = 0, oy = 0;
    const clamp = () => { const sw = img.naturalWidth * base * z, sh = img.naturalHeight * base * z; ox = Math.min(0, Math.max(fw - sw, ox)); oy = Math.min(0, Math.max(fh - sh, oy)); };
    const draw = () => { clamp(); el.style.width = img.naturalWidth * base * z + 'px'; el.style.transform = `translate(${ox}px,${oy}px)`; };
    ox = (fw - img.naturalWidth * base) / 2; oy = (fh - img.naturalHeight * base) / 2; draw();
    const zoomTo = (nz, cx = fw / 2, cy = fh / 2) => { nz = Math.max(1, Math.min(4, nz)); ox = cx - (cx - ox) * nz / z; oy = cy - (cy - oy) * nz / z; z = nz; zoomIn.value = z; draw(); };
    zoomIn.oninput = () => zoomTo(Number(zoomIn.value));
    box.addEventListener('wheel', (e) => { e.preventDefault(); const r = box.getBoundingClientRect(); zoomTo(z * (e.deltaY < 0 ? 1.08 : 0.92), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    const pts = new Map(); let last = null, pinch = null;
    box.onpointerdown = (e) => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); last = [e.clientX, e.clientY]; if (pts.size === 2) { const [a, c] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - c[0], a[1] - c[1]), z }; } };
    box.onpointermove = (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch) { const [a, c] = [...pts.values()]; zoomTo(pinch.z * Math.hypot(a[0] - c[0], a[1] - c[1]) / pinch.d); return; }
      ox += e.clientX - last[0]; oy += e.clientY - last[1]; last = [e.clientX, e.clientY]; draw();
    };
    box.onpointerup = box.onpointercancel = (e) => { pts.delete(e.pointerId); pinch = null; const p = [...pts.values()][0]; if (p) last = p; };
    b.querySelector('#cok').onclick = () => {
      const s = base * z, c = document.createElement('canvas'); c.width = outW; c.height = outH;
      c.getContext('2d').drawImage(img, -ox / s, -oy / s, fw / s, fh / s, 0, 0, outW, outH);
      c.toBlob((out) => { S.sheetClose = null; closeSheet(); resolve(out); }, 'image/jpeg', 0.92);
    };
  });
}
async function shrink(file, max) {
  let img; try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('blob'))), 'image/jpeg', 0.9));
}
// A small copy (max 512 px) that AI Guardian checks, so the full photo never has to leave the EU storage.
async function frameOf(blob) { try { return await shrink(blob, 512); } catch { return null; } }
// Videos are checked in the browser: size, length, a cover image and three small frames for AI Guardian.
function videoMeta(file) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(file);
    const fail = () => { clearTimeout(to); URL.revokeObjectURL(url); reject(new Error('bad_video')); };
    const to = setTimeout(fail, 20000);
    const grab = (time, max) => new Promise((res) => {
      v.onseeked = () => {
        v.onseeked = null;
        const k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => res(b), 'image/jpeg', 0.82);
      };
      v.currentTime = Math.max(0.05, time);
    });
    v.onerror = fail;
    v.onloadeddata = async () => {
      if (!v.videoWidth) return fail();
      const d = isFinite(v.duration) ? v.duration : 0;
      try {
        const thumb = await grab(Math.min(1, d / 3), 720);
        const frames = [];
        for (const f of [0.15, 0.5, 0.85]) frames.push(await grab(d * f, 512));
        clearTimeout(to); URL.revokeObjectURL(url);
        resolve({ duration: d, width: v.videoWidth, height: v.videoHeight, thumb, frames: frames.filter(Boolean) });
      } catch { fail(); }
    };
    v.src = url; v.load();
  });
}
// Five frames spread over a video, for AI Verify (the face from several sides).
async function videoFrames(file, n = 5) {
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
  const url = URL.createObjectURL(file); v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; setTimeout(rej, 15000); v.load(); });
  const d = isFinite(v.duration) ? v.duration : 5, out = [];
  for (let i = 0; i < n; i++) {
    await new Promise((res) => { v.onseeked = res; v.currentTime = Math.max(0.05, (d * (i + 0.5)) / n); });
    const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)); const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    out.push(await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85)));
  }
  URL.revokeObjectURL(url); return out.filter(Boolean);
}
// Music picker: Spotify (link or search) and, for videos, Kring Sounds that get mixed into the spin.
async function musicSheet({ sounds = false, video = true, current = null, keepOriginal = false, title } = {}, onPick) {
  let cfg = { spotifySearch: false }; try { cfg = await api('/api/music/config'); } catch {}
  let mine = { connected: false, recent: [], top: [] }; let spot = { available: false }; try { spot = await api('/api/spotify/status'); if (spot.connected) mine = await api('/api/spotify/mine'); } catch {}
  let list = []; if (sounds) { try { list = (await api('/api/sounds')).sounds; } catch {} }
  const tab = 'find';
  const b = openSheet(`<h3>${esc(title || t('add_music'))}</h3><div class="body">
    <div class="seg" style="margin-bottom:12px"><button data-mt="find" class="on">${ic('i-search')} ${t('search')}</button>${sounds ? `<button data-mt="sounds">Kring Sounds</button>` : ''}<button data-mt="spotify">${t('music_more')}</button></div>
    <div id="mt-find"><input class="input" id="dzq" type="search" placeholder="${t('search_song')}" autocomplete="off"><div class="list" id="dzr" style="margin:8px -16px"><div class="spin"></div></div><p class="hint">${t('deezer_note')}</p></div>
    <div id="mt-sounds" hidden>
      <p class="muted small" style="margin-top:0">${t('sounds_intro')}</p>
      <div class="list" style="margin:0 -16px">${list.map((x) => `<div class="li"><button class="ib" data-play="${esc(x.url)}" aria-label="${t('preview')}">${ic('i-play')}</button><div class="t"><b>${esc(x.title)}</b><small>${esc(x.artist || '')} · ${Math.round(x.duration || 0)}s</small></div><button class="btn sm ${current && current.type === 'sound' && current.id === x.id ? 'primary' : ''}" data-snd="${x.id}">${t('choose')}</button></div>`).join('') || `<p class="muted small pad">${t('no_sounds')}</p>`}</div>
      ${video ? `<label class="row" style="margin:12px 0"><input type="checkbox" id="keep" ${keepOriginal ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--brand)"> <span class="small">${t('keep_original')}</span></label>` : ''}
    </div>
    <div id="mt-spotify" hidden>
      ${mine.connected ? `${[['top', mine.top], ['recent', mine.recent]].filter(([, l]) => l.length).map(([k, l]) => `<div class="sect" style="padding:6px 0">${t('spot_' + k)}</div><div class="list" style="margin:0 -16px 8px">${l.slice(0, 10).map((x) => `<button class="li" style="width:100%;text-align:left" data-track="${esc(JSON.stringify(x))}">${x.thumb ? `<img class="thumb" src="${esc(x.thumb)}" alt="">` : ic('i-music')}<div class="t"><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></div></button>`).join('')}</div>`).join('')}`
        : spot.available ? `<button class="btn block spotify-btn" id="spcon" style="margin-bottom:12px">${ic('i-music')} ${t('spot_connect')}</button>` : ''}
      ${cfg.spotifySearch ? `<input class="input" id="sq" type="search" placeholder="${t('search_song')}" autocomplete="off"><div class="list" id="sr" style="margin:8px -16px"></div><p class="muted small center">${t('or')}</p>`
        : `<div class="spot-steps"><div class="row"><input class="input grow" id="sqx" type="search" placeholder="${t('search_song')}" autocomplete="off"><a class="btn spotify-btn" id="sqgo" href="https://open.spotify.com/search" target="_blank" rel="noopener">${ic('i-search')}</a></div>
           <ol class="small muted"><li>${t('spot_step1')}</li><li>${t('spot_step2')}</li><li>${t('spot_step3')}</li></ol></div>`}
      <div class="svc-row"><a class="svc sp" href="https://open.spotify.com/search" target="_blank" rel="noopener">Spotify</a><a class="svc sc" href="https://soundcloud.com/search" target="_blank" rel="noopener">SoundCloud</a><a class="svc yt" href="https://music.youtube.com/search" target="_blank" rel="noopener">YouTube Music</a></div>
      <label class="field"><span>${t('music_link')}</span><div class="row"><input class="input grow" id="sl" placeholder="${t('music_link_ph')}" autocomplete="off"><button class="btn" id="paste" type="button">${t('paste')}</button></div></label>
      <button class="btn block spotify-btn" id="slb">${t('add_link')}</button>
      ${sounds ? `<p class="hint" style="margin-top:10px">${t('spotify_video_note')}</p>` : ''}
    </div>
    ${current ? `<div style="height:10px"></div><button class="btn danger block" id="mrm">${t('remove_music')}</button>` : ''}
    <audio id="prev" preload="none"></audio></div>`, { onClose: () => { const a = $('#prev'); if (a) a.pause(); } });
  const done = (m) => { const keep = !!$('#keep')?.checked; $('#prev')?.pause(); S.sheetClose = null; closeSheet(); onPick(m, keep); };
  b.querySelectorAll('[data-mt]').forEach((x) => (x.onclick = () => { b.querySelectorAll('[data-mt]').forEach((y) => y.classList.toggle('on', y === x)); for (const k of ['find', 'sounds', 'spotify']) { const el = $('#mt-' + k); if (el) el.hidden = x.dataset.mt !== k; } }));
  const dzDraw = async (q) => { try { const { tracks } = await api('/api/music/find?q=' + encodeURIComponent(q || '')); $('#dzr').innerHTML = tracks.map((x) => `<div class="li"><button class="ib" data-play="/api/music/preview/${esc(x.id)}" aria-label="${t('preview')}">${ic('i-play')}</button>${x.thumb ? `<img class="thumb" src="${esc(x.thumb)}" alt="">` : ''}<div class="t"><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></div><button class="btn sm" data-track="${esc(JSON.stringify(x))}">${t('choose')}</button></div>`).join('') || `<p class="muted small pad">${t('no_results')}</p>`; } catch { $('#dzr').innerHTML = ''; } };
  dzDraw(''); let dzt; $('#dzq').oninput = (e) => { clearTimeout(dzt); dzt = setTimeout(() => dzDraw(e.target.value.trim()), 300); };
  b.onclick = async (e) => {
    const pl = e.target.closest('[data-play]'); if (pl) { const a = $('#prev'); if (a.dataset.src === pl.dataset.play && !a.paused) a.pause(); else { a.src = pl.dataset.play; a.dataset.src = pl.dataset.play; a.play().catch(() => {}); } }
    const sn = e.target.closest('[data-snd]'); if (sn) { const x = list.find((y) => y.id === Number(sn.dataset.snd)); done({ type: 'sound', id: x.id, title: x.title, artist: x.artist }); }
    const tr = e.target.closest('[data-track]'); if (tr) done(JSON.parse(tr.dataset.track));
    if (e.target.closest('#mrm')) done(null);
    if (e.target.closest('#slb')) { try { const r = await api('/api/music/lookup?url=' + encodeURIComponent($('#sl').value.trim())); done(r.track); } catch (err) { toast(errText(err)); } }
  };
  $('#spcon')?.addEventListener('click', async () => { try { location.href = (await api('/api/spotify/connect', { method: 'POST' })).url; } catch (err) { toast(errText(err)); } });
  $('#sqx')?.addEventListener('input', (e) => { const q = encodeURIComponent(e.target.value.trim()); $('#sqgo').href = 'https://open.spotify.com/search/' + q; const sp = $('.svc.sp'), sc = $('.svc.sc'), yt = $('.svc.yt'); if (sp) sp.href = 'https://open.spotify.com/search/' + q; if (sc) sc.href = 'https://soundcloud.com/search?q=' + q; if (yt) yt.href = 'https://music.youtube.com/search?q=' + q; });
  $('#sqx')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#sqgo').click(); } });
  $('#paste')?.addEventListener('click', async () => { try { $('#sl').value = (await navigator.clipboard.readText()).trim(); if (/spotify|soundcloud|youtu/.test($('#sl').value)) $('#slb').click(); } catch { toast(t('paste_manual')); } });
  $('#sl')?.addEventListener('paste', () => setTimeout(() => { if (/open\.spotify\.com\/(intl-[a-z]+\/)?track\/|soundcloud\.com\/|youtu\.?be/.test($('#sl').value)) $('#slb').click(); }, 50));
  let tm; $('#sq')?.addEventListener('input', (e) => { clearTimeout(tm); tm = setTimeout(async () => {
    const q = e.target.value.trim(); if (!q) return ($('#sr').innerHTML = '');
    try { const { tracks } = await api('/api/music/search?q=' + encodeURIComponent(q)); $('#sr').innerHTML = tracks.map((x) => `<button class="li" style="width:100%;text-align:left" data-track="${esc(JSON.stringify(x))}">${x.thumb ? `<img class="thumb" src="${esc(x.thumb)}" alt="">` : ic('i-music')}<div class="t"><b>${esc(x.title)}</b><small>${esc(x.artist)}</small></div></button>`).join(''); } catch {}
  }, 300); });
}
function countrySheet(onPick, canClear) {
  const sorted = [...S.countries].map((c) => ({ ...c, label: countryName(c.code) })).sort((a, b) => a.label.localeCompare(b.label, S.lang));
  const b = openSheet(`<h3>${t('passport_add')}</h3><div class="body"><input class="input" id="cq" type="search" placeholder="${t('search_country')}" autofocus>
    ${canClear ? `<button class="btn block" id="cclear" style="margin-top:8px">${t('no_country')}</button>` : ''}<div class="country-list" id="cl"></div></div>`);
  const draw = (q) => { const ql = q.toLowerCase(); $('#cl').innerHTML = sorted.filter((c) => !q || c.label.toLowerCase().includes(ql) || c.name.toLowerCase().includes(ql)).map((c) => `<button data-c="${c.code}"><img src="/flags/${c.code}.svg" alt="" loading="lazy">${esc(c.label)}</button>`).join(''); };
  draw(''); $('#cq').oninput = (e) => draw(e.target.value);
  b.onclick = (e) => { const c = e.target.closest('[data-c]'); if (c) { closeSheet(); onPick(c.dataset.c); } if (e.target.id === 'cclear') { closeSheet(); onPick(null); } };
}

// ---------------------------------------------------------------- PROFILE
route(/^\/u\/([a-z0-9._]+)(?:\/(followers|following))?$/, async (username, list) => {
  const v = shell(topbar(username, { back: username !== S.me.username, switcher: username === S.me.username, right: username === S.me.username ? `<button class="ib" data-accounts aria-label="${t('acc_switch')}" title="${t('acc_switch')}">${ic('i-users')}</button><a class="ib" href="#/settings" aria-label="${t('settings')}">${ic('i-settings')}</a>` : '' }) + '<div id="pv"><div class="spin"></div></div>', { wide: true });
  let d;
  try { d = await api('/api/users/' + username); } catch { $('#pv').innerHTML = empty('i-users', t('user_not_found'), t('not_found_text')); return; }
  const u = d.user, me = u.id === S.me.id;
  if (!me && !list) track('profile', { userId: u.id });
  if (list) return userListView(u, list, d);
  const tab = S.query.get('tab') || 'grid';
  const tabs = [['grid', 'i-grid'], ['reels', 'i-reels'], ['reposts', 'i-repeat'], ['tagged', 'i-at'], ['passport', 'i-flag'], ...(me ? [['saved', 'i-save']] : [])];
  $('#pv').innerHTML = `${u.banner ? `<div class="prof-banner"><img src="${esc(u.banner)}" alt=""></div>` : ''}<div class="prof ${u.banner ? 'has-banner' : ''}">
      <div class="prof-top"><span class="prof-av">${av(u, 86)}</span>
        <div class="prof-stats"><button><b>${nf(d.counts.posts)}</b><span>${t('posts')}</span></button>
          <a href="#/u/${esc(u.username)}/followers" style="display:grid;padding:4px"><b>${nf(d.counts.followers)}</b><span>${t('followers')}</span></a>
          <a href="#/u/${esc(u.username)}/following" style="display:grid;padding:4px"><b>${nf(d.counts.following)}</b><span>${t('following')}</span></a></div></div>
      <div class="prof-name">${nameTag(u, { display: true })}${u.verifiedLabel ? ` <span class="chip" style="margin-left:4px">${esc(u.verifiedLabel)}</span>` : ''}${u.role ? ` <span class="chip brand">${u.role === 'owner' ? t('role_owner') : t('role_mod')}</span>` : ''}</div>
      ${u.bio ? `<div class="prof-bio">${richText(u.bio)}</div>` : ''}
      ${u.song ? `<div class="prof-song">${musicChip(u.song)}</div>` : me ? `<div class="prof-song"><button class="music-chip add" id="addsong">${ic('i-music')}<span>${t('add_favorite_song')}</span></button></div>` : ''}
      ${!u.bio && me ? `<a class="small" href="#/settings/edit" style="color:var(--blue)">+ ${t('add_bio')}</a>` : ''}
      ${u.status ? `<div class="status-bubble">${u.status.photo ? `<img src="${esc(u.status.photo)}" alt="">` : ''}<div>${u.status.emoji ? `<span class="emo">${esc(u.status.emoji)}</span> ` : ''}${esc(u.status.text || '')}${u.status.music ? musicChip(u.status.music, 'sm') : ''}</div></div>` : me ? `<a class="small" href="#/settings/status" style="color:var(--blue)">+ ${t('set_status')}</a>` : ''}
      ${d.duos?.length ? `<div class="chips" style="margin-top:6px">${d.duos.map((x) => `<a class="chip" href="#/d/${esc(x.handle)}">${ic('i-users')} ${esc(x.name)}</a>`).join('')}</div>` : ''}
      <div class="hl-row" id="hlrow"></div>
      ${d.followsYou ? `<span class="chip">${t('follows_you')}</span>` : ''}
      <div class="prof-btns">${me ? `<a class="btn" href="#/settings/edit">${t('edit_profile')}</a><a class="btn" href="#/stats">${t('stats_btn')}</a><a class="btn" href="#/albums">${t('albums')}</a><button class="btn" data-a="share-profile">${t('share_profile')}</button>`
        : `${followBtn(u.id, d.follow, 'btn')}<a class="btn" href="#/messages/${u.id}">${t('message')}</a><button class="btn" style="flex:0 0 44px;padding:0" id="pmenu" aria-label="${t('options')}">${ic('i-dots')}</button>`}</div>
    </div>
    ${d.canView ? `<div class="tabs">${tabs.map(([k, i]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}" aria-label="${t('tab_' + k)}">${ic(i)}</button>`).join('')}</div><div id="tabv"></div>`
      : `${empty('i-lock', t('private_account'), t('private_text'))}`}`;
  $$('[data-tab]').forEach((b) => (b.onclick = () => go(`/u/${u.username}?tab=${b.dataset.tab}`)));
  api(`/api/users/${u.id}/highlights`).then(({ highlights }) => {
    const row = $('#hlrow'); if (!row || (!highlights.length && !me)) return;
    row.innerHTML = (me ? `<a class="hl" href="#/settings/highlights"><span class="hl-c add">${ic('i-plus')}</span><span>${t('new')}</span></a>` : '') + highlights.map((h) => `<button class="hl" data-hl="${h.id}"><span class="hl-c">${h.cover ? `<img src="${esc(h.cover)}" alt="">` : ''}</span><span>${esc(h.title)}</span></button>`).join('');
    row.onclick = (e) => { const b = e.target.closest('[data-hl]'); if (b) openHighlight(Number(b.dataset.hl)); };
  }).catch(() => {});
  $('#addsong')?.addEventListener('click', () => musicSheet({ sounds: false, title: t('favorite_song') }, async (m) => { if (!m) return; try { await api('/api/me', { method: 'PATCH', body: { song: m } }); S.me.song = m; render(); } catch (err) { toast(errText(err)); } }));
  $('[data-a=share-profile]')?.addEventListener('click', async () => { const url = location.origin + '/#/u/' + u.username; try { if (navigator.share) return await navigator.share({ url }); await navigator.clipboard.writeText(url); toast(t('link_copied')); } catch {} });
  $('#pmenu')?.addEventListener('click', () => {
    const b = openSheet(`<div class="list"><button class="menu-li red" data-m="report">${ic('i-shield')}${t('report')}</button>
      <button class="menu-li red" data-m="block">${d.blocked ? t('unblock') : t('block_user', { u: u.username })}</button>
      ${d.followsYou ? `<button class="menu-li" data-m="remove">${t('remove_follower')}</button>` : ''}
      ${S.me.role !== 'user' ? `<a class="menu-li" href="#/hq?tab=users&q=${esc(u.username)}">${ic('i-hq')}${t('open_in_hq')}</a>` : ''}
      <button class="menu-li" data-a="close-sheet">${t('cancel')}</button></div>`);
    b.onclick = async (e) => {
      const m = e.target.closest('[data-m]')?.dataset.m;
      if (m === 'report') reportSheet('user', u.id);
      if (m === 'block') { closeSheet(); if (d.blocked) { await api(`/api/users/${u.id}/block`, { method: 'DELETE' }); render(); } else blockUser(u); }
      if (m === 'remove') { closeSheet(); await api(`/api/users/${u.id}/follower`, { method: 'DELETE' }); toast(t('removed')); render(); }
    };
  });
  if (!d.canView) return;
  const tv = $('#tabv');
  if (tab === 'grid') { const ps = d.posts.filter((p) => !p.album || p.audience !== 'album'); tv.innerHTML = ps.length ? `<div class="grid3">${ps.map(gridCell).join('')}</div>` : empty('i-camera', me ? t('share_first') : t('no_posts'), me ? t('share_first_text') : '', me ? `<a class="btn primary" href="#/create">${t('create')}</a>` : ''); }
  if (tab === 'reels') { const rs = d.posts.filter((p) => p.isVideo); tv.innerHTML = rs.length ? `<div class="grid3 tall">${rs.map(gridCell).join('')}</div>` : empty('i-reels', t('no_reels'), ''); }
  if (tab === 'saved') { const { posts } = await api('/api/saved'); tv.innerHTML = posts.length ? `<div class="grid3">${posts.map(gridCell).join('')}</div>` : empty('i-save', t('no_saved'), t('no_saved_text')); }
  if (tab === 'passport') tv.innerHTML = passportHTML(d.passport, me);
  if (tab === 'tagged') { const { posts } = await api(`/api/users/${u.id}/tagged`); tv.innerHTML = posts.length ? `<div class="grid3">${posts.map(gridCell).join('')}</div>` : empty('i-at', t('no_tagged'), ''); }
  if (tab === 'reposts') { const { posts } = await api(`/api/users/${u.id}/reposts`); tv.innerHTML = posts.length ? `<div class="grid3">${posts.map(gridCell).join('')}</div>` : empty('i-repeat', t('no_reposts'), me ? t('no_reposts_me') : ''); }
});
function passportHTML(pp, me) {
  const total = S.countries.length;
  const byCont = {};
  for (const c of S.countries) { byCont[c.continent] = byCont[c.continent] || { all: 0, got: 0 }; byCont[c.continent].all++; }
  const got = new Set(pp.map((x) => x.code));
  for (const c of S.countries) if (got.has(c.code)) byCont[c.continent].got++;
  const pct = Math.round((pp.length / total) * 1000) / 10;
  return `<div class="passport"><div class="pp-head"><div class="small" style="opacity:.9;font-weight:700">${ic('i-flag')} ${t('passport')}</div>
      <b>${pp.length}</b> <span style="font-size:18px;font-weight:700">/ ${total} ${t('countries')}</span><div class="pp-bar"><i style="width:${Math.max(pct, pp.length ? 2 : 0)}%"></i></div>
      <div class="small" style="margin-top:8px;opacity:.9">${t('passport_pct', { p: pct })}</div></div>
    <div class="conts">${Object.entries(byCont).filter(([k]) => k && k !== 'null' && k !== 'undefined').map(([k, v]) => `<div><b>${v.got}/${v.all}</b>${esc(t('cont_' + k.toLowerCase().replace(/\s+/g, '_')))}</div>`).join('')}</div>
    ${pp.length ? `<div class="flags">${pp.sort((a, b) => b.posts - a.posts).map((x) => `<div class="flag"><img src="/flags/${esc(x.code)}.svg" alt="" loading="lazy">${esc(countryName(x.code))}<span class="muted small">${t(x.posts === 1 ? 'n_post' : 'n_posts', { n: x.posts })}</span></div>`).join('')}</div>`
      : `<p class="muted center">${me ? t('passport_empty_me') : t('passport_empty')}</p>`}</div>`;
}
async function userListView(u, which, d) {
  $('#view').querySelector('h1').textContent = t(which);
  try {
    const { users } = await api(`/api/users/${u.id}/list/${which}`);
    $('#pv').innerHTML = users.length ? `<div class="list">${users.map((x) => userLi(x)).join('')}</div>` : empty('i-users', t('nobody_yet'), '');
  } catch (e) { $('#pv').innerHTML = `<p class="pad">${errText(e)}</p>`; }
}

// ---------------------------------------------------------------- NOTIFICATIONS
route(/^\/notifications$/, async () => {
  shell(topbar(t('notifications')) + '<div id="nv"><div class="spin"></div></div>');
  const [{ items }, { users: reqs }] = await Promise.all([api('/api/notifications'), api('/api/requests')]);
  api('/api/notifications/read', { method: 'POST' }).then(refreshBadges).catch(() => {});
  const text = (n) => {
    const who = n.actor ? `<b>${esc(n.actor.username)}</b>` : '';
    const reasonTxt = n.text ? esc(String(n.text).split('|').pop()) : '';
    switch (n.type) {
      case 'like': return t('n_like', { u: who });
      case 'comment': return t('n_comment', { u: who, text: esc(n.text || '') });
      case 'follow': return t('n_follow', { u: who });
      case 'follow_request': return t('n_follow_request', { u: who });
      case 'follow_accepted': return t('n_follow_accepted', { u: who });
      case 'mention': return t('n_mention', { u: who });
      case 'removed': return t('n_removed', { reason: n.text === 'guardian' ? t('by_guardian') : reasonTxt });
      case 'comment_removed': return t('n_comment_removed', { reason: reasonTxt });
      case 'profile_cleared': return t('n_profile_cleared', { reason: reasonTxt });
      case 'warning': return t('n_warning', { reason: reasonTxt });
      case 'verified': return t('n_verified');
      case 'verify_rejected': return t('n_verify_rejected');
      case 'appeal_won': return t('n_appeal_won');
      case 'appeal_lost': return t('n_appeal_lost', { note: reasonTxt });
      case 'album_join': return t('n_album_join', { u: who, album: esc(n.text || '') });
      case 'recap': return t('n_recap', { album: esc(n.text || '') });
      case 'reply': return t('n_reply', { u: who, text: esc(n.text || '') });
      case 'comment_like': return t('n_comment_like', { u: who });
      case 'repost': return t('n_repost', { u: who });
      case 'tagged': return t('n_tagged', { u: who });
      case 'screenshot': return t('n_screenshot', { u: who });
      case 'duo_invite': return t('n_duo_invite', { u: who, name: esc(n.text || '') });
      case 'duo_accepted': return t('n_duo_accepted', { u: who, name: esc(n.text || '') });
      case 'duo_post': return t('n_duo_post', { u: who, name: esc(n.text || '') });
      case 'new_login': return t('n_new_login', { d: esc(n.text || '') });
      case 'invite_joined': return t('n_invite_joined', { u: who });
      case 'story_share': return t('n_story_share', { u: who });
      case 'staff_2fa': return t('n_staff_2fa');
      case 'challenge': return t('n_challenge', { tag: esc(n.text || '') });
      case 'featured': return t('n_featured');
      case 'group_added': return t('n_group_added', { u: who, name: esc(n.text || '') });
      case 'streak_risk': return t('n_streak_risk', { u: who, n: esc(n.text || '') });
      case 'story_answer': return t('n_story_answer', { u: who, text: esc(n.text || '') });
      case 'countdown': return t('n_countdown', { text: esc(n.text || '') });
      case 'verify_review': return t('n_verify_review', { u: esc(n.text || '') });
      case 'mention_comment': return t('n_mention_comment', { u: who, text: esc(n.text || '') });
      case 'failed': return t('n_failed');
      default: return esc(n.type);
    }
  };
  const appealable = (n) => (n.type === 'removed' && n.postId) || n.type === 'comment_removed';
  $('#nv').innerHTML = `${reqs.length ? `<div class="sect">${t('follow_requests')}</div><div class="list">${reqs.map((u) => userLi(u, `<span class="row"><button class="btn sm blue" data-req="accept" data-uid="${u.id}">${t('accept')}</button><button class="btn sm" data-req="decline" data-uid="${u.id}">${t('decline')}</button></span>`)).join('')}</div>` : ''}
    ${items.length ? `<div class="list">${items.map((n) => `<div class="li ${n.read ? '' : 'unread'}">
      ${n.actor ? `<a href="#/u/${esc(n.actor.username)}">${av(n.actor, 44)}</a>` : `<span class="av" style="width:44px;height:44px;background:var(--grad)">${ic(['removed', 'comment_removed', 'warning', 'profile_cleared'].includes(n.type) ? 'i-shield' : n.type === 'verified' ? 'i-check' : 'i-bot')}</span>`}
      <div class="t" style="white-space:normal">${text(n)} <span class="muted small">${esc(ago(n.createdAt))}</span>${n.type === 'challenge' ? `<div style="margin-top:6px"><a class="btn sm primary" href="#/create?tag=${encodeURIComponent(n.text || '')}">📸 ${t('ch_join')}</a></div>` : ''}${n.type === 'staff_2fa' ? `<div style="margin-top:6px"><a class="btn sm primary" href="#/settings/2fa">${t('n_staff_2fa_btn')}</a></div>` : ''}
        ${appealable(n) ? `<div><button class="btn sm" style="margin-top:6px" data-appeal="${n.type === 'removed' ? 'post' : 'comment'}" data-tid="${n.type === 'removed' ? n.postId : String(n.text).split('|')[0]}">${t('appeal')}</button></div>` : ''}</div>
      ${n.thumb ? `<a href="#/p/${n.postId}"><img class="thumb" src="${esc(n.thumb)}" alt=""></a>` : ''}</div>`).join('')}</div>`
      : !reqs.length ? empty('i-heart', t('no_notifications'), t('no_notifications_text')) : ''}`;
  $('#nv').onclick = async (e) => {
    const r = e.target.closest('[data-req]'), ap = e.target.closest('[data-appeal]');
    if (r) { await api(`/api/requests/${r.dataset.uid}/${r.dataset.req}`, { method: 'POST' }); r.closest('.li').remove(); refreshBadges(); }
    if (ap) appealSheet(ap.dataset.appeal, Number(ap.dataset.tid));
  };
});
function appealSheet(type, id) {
  const b = openSheet(`<h3>${t('appeal')}</h3><div class="body"><p class="muted center" style="margin-top:0">${t('appeal_text')}</p>
    <label class="field"><span>${t('appeal_why')}</span><textarea class="input" id="apt" maxlength="1000" autofocus></textarea></label>
    <button class="btn primary block" id="aps">${t('send')}</button></div>`);
  b.querySelector('#aps').onclick = async () => {
    try { await api('/api/appeals', { method: 'POST', body: { targetType: type, targetId: id, text: $('#apt').value } }); closeSheet(); toast(t('appeal_sent')); if (type === 'ban') render(); } catch (e) { toast(errText(e)); }
  };
}

// ---------------------------------------------------------------- MESSAGES
route(/^\/messages$/, async () => {
  shell(topbar(t('messages'), { right: `<button class="ib" id="newgrp" aria-label="${t('new_group')}">${ic('i-users')}</button><button class="ib" id="newdm" aria-label="${t('new_message')}">${ic('i-plus')}</button>` }) + '<div id="mv"><div class="spin"></div></div>');
  const [{ conversations }, { chats }] = await Promise.all([api('/api/conversations'), api('/api/chats').catch(() => ({ chats: [] }))]);
  const items = [...conversations.map((c) => ({ ...c, kind: 'dm' })), ...chats.map((c) => ({ ...c, kind: 'group' }))].sort((a, b) => b.at - a.at);
  const fire = (c) => c.streak >= 2 ? `<span class="streak ${c.streakRisk ? 'risk' : ''}" title="${t('streak_days', { n: c.streak })}">🔥${c.streak}${c.streakRisk ? '⏳' : ''}</span>` : '';
  const unread = (n) => n ? `<span class="dot" style="position:static">${n > 99 ? '99+' : n}</span>` : '';
  $('#mv').innerHTML = items.length ? `<div class="list">${items.map((c) => c.kind === 'group'
    ? `<a class="li ${c.unread ? 'unread' : ''}" href="#/groups/${c.id}">${groupAv(c.members, 52)}<div class="t"><b>${esc(c.name)}</b><small>${esc(c.last || t('group_n_members', { n: c.count }))} · ${esc(ago(c.at))}</small></div>${c.muted ? ic('i-mute') : ''}${unread(c.unread)}</a>`
    : `<a class="li ${c.unread ? 'unread' : ''}" href="#/messages/${c.user.id}">${av(c.user, 52)}<div class="t">${nameTag(c.user)}<small>${c.lastMine ? t('you') + ': ' : ''}${esc(c.last)} · ${esc(ago(c.at))}</small></div>${fire(c)}${unread(c.unread)}</a>`).join('')}</div>
    ${conversations.some((c) => c.streak >= 2) ? `<p class="hint pad">${t('streak_hint')}</p>` : ''}`
    : empty('i-send', t('no_messages'), t('no_messages_text'));
  $('#newdm').onclick = () => {
    openSheet(`<h3>${t('new_message')}</h3><div class="body"><input class="input" id="dq" type="search" placeholder="${t('search')}" autofocus></div><div class="list" id="dr"></div>`);
    let tm; $('#dq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(async () => { const q = e.target.value.trim(); if (!q) return ($('#dr').innerHTML = ''); const { users } = await api('/api/search?q=' + encodeURIComponent(q)); $('#dr').innerHTML = users.filter((u) => u.id !== S.me.id).map((u) => `<a class="li" href="#/messages/${u.id}">${av(u, 40)}<div class="t">${nameTag(u)}<small>${esc(u.displayName)}</small></div></a>`).join(''); }, 200); };
  };
  $('#newgrp').onclick = () => pickPeople({ title: t('new_group'), withName: true, button: t('create_group') }, async (ids, name) => { const r = await api('/api/chats', { method: 'POST', body: { name, members: ids } }); go('/groups/' + r.id); });
});
// Small stacked avatars for a group.
function groupAv(members, size) {
  const m = (members || []).filter((u) => u.id !== S.me?.id).slice(0, 2);
  if (m.length < 2) return av(m[0] || S.me, size);
  return `<span class="gav" style="width:${size}px;height:${size}px">${av(m[0], Math.round(size * 0.68))}${av(m[1], Math.round(size * 0.68))}</span>`;
}
// Sheet to pick people (for a new group, or to add members). Suggests people you follow.
async function pickPeople({ title, withName = false, button }, done) {
  const picked = new Map();
  const b = openSheet(`<h3>${esc(title)}</h3><div class="body">${withName ? `<input class="input" id="gname" maxlength="50" placeholder="${t('group_name_ph')}" style="margin-bottom:8px">` : ''}
    <div class="chips" id="gsel"></div><input class="input" id="gq" type="search" placeholder="${t('search')}"></div><div class="list" id="gres"><div class="spin"></div></div>
    <div class="body"><button class="btn primary block" id="gok" disabled>${esc(button)}</button></div>`);
  const sel = () => { b.querySelector('#gsel').innerHTML = [...picked.values()].map((u) => `<button class="chip on" data-un="${u.id}">${esc(u.username)} ×</button>`).join(''); b.querySelector('#gok').disabled = !picked.size || (withName && !b.querySelector('#gname').value.trim()); b.querySelectorAll('[data-pick]').forEach((x) => x.classList.toggle('on', picked.has(Number(x.dataset.pick)))); };
  const show = (users) => { b.querySelector('#gres').innerHTML = users.filter((u) => u.id !== S.me.id).map((u) => `<button class="li pick" data-pick="${u.id}">${av(u, 40)}<div class="t">${nameTag(u)}<small>${esc(u.displayName)}</small></div><span class="tick">${ic('i-check')}</span></button>`).join('') || `<p class="muted small pad">${t('nothing_found')}</p>`; b._users = new Map([...(b._users || []), ...users.map((u) => [u.id, u])]); sel(); };
  try { const r = await api('/api/share-targets'); show(r.users || []); } catch { show([]); }
  let tm; b.querySelector('#gq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(async () => { const q = e.target.value.trim(); if (!q) return; const { users } = await api('/api/search?q=' + encodeURIComponent(q)); show(users); }, 200); };
  b.querySelector('#gname')?.addEventListener('input', sel);
  b.onclick = async (e) => {
    const p = e.target.closest('[data-pick]'), un = e.target.closest('[data-un]');
    if (p) { const id = Number(p.dataset.pick); if (picked.has(id)) picked.delete(id); else if (picked.size < 31) picked.set(id, b._users.get(id)); sel(); }
    if (un) { picked.delete(Number(un.dataset.un)); sel(); }
    if (e.target.closest('#gok')) { try { await done([...picked.keys()], b.querySelector('#gname')?.value.trim()); closeSheet(); } catch (err) { toast(errText(err)); } }
  };
}
route(/^\/groups\/(\d+)$/, async (id) => {
  shell(`<div id="th">${topbar('…')}</div><div class="chat"><div class="msgs" id="msgs"><div class="spin"></div></div><form class="composer" id="mf"><input class="input" id="mt" maxlength="2000" placeholder="${t('message_placeholder')}" autocomplete="off"><button class="btn primary" aria-label="${t('send')}">${ic('i-send')}</button></form></div>`);
  let lastId = 0, first = true, chat = null, lastFrom = 0;
  const draw = (msgs) => {
    const box = $('#msgs'); if (first) box.innerHTML = '';
    let lastT = Number(box.dataset.lt || 0);
    for (const m of msgs) {
      if (m.createdAt - lastT > 3600e3) { box.insertAdjacentHTML('beforeend', `<div class="msg-time">${esc(new Date(m.createdAt).toLocaleString(S.lang, { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }))}</div>`); lastFrom = 0; }
      lastT = m.createdAt;
      if (m.system) { box.insertAdjacentHTML('beforeend', `<div class="msg-sys">${esc(m.text)}</div>`); lastFrom = 0; }
      else {
        const who = !m.mine && m.user && m.user.id !== lastFrom ? `<a class="msg-who" href="#/u/${esc(m.user.username)}">${av(m.user, 22)}<b>${esc(m.user.displayName || m.user.username)}</b></a>` : '';
        if (m.post) box.insertAdjacentHTML('beforeend', `${who}<div class="msg-post ${m.mine ? 'me' : ''}">${m.post.gone ? `<div class="msg muted">${t('post_gone')}</div>` : `<a class="shared-card" href="#/p/${m.post.id}"><img src="${esc(m.post.thumb)}" alt=""></a>`}</div>`);
        if (m.text) box.insertAdjacentHTML('beforeend', `${m.post ? '' : who}<div class="msg ${m.mine ? 'me' : ''} ${who ? '' : 'cont'}">${richText(m.text)}</div>`);
        lastFrom = m.mine ? -1 : m.user?.id || 0;
      }
      lastId = Math.max(lastId, m.id);
    }
    box.dataset.lt = lastT;
    if (msgs.length || first) box.scrollTop = box.scrollHeight;
  };
  const head = () => {
    $('#th').innerHTML = `<header class="topbar"><button class="ib" data-a="back">${ic('i-back')}</button><button class="row grow gh" id="ghd">${groupAv(chat.members, 34)}<span class="t"><b>${esc(chat.name)}</b><small class="muted">${t('group_n_members', { n: chat.count })}</small></span></button><button class="ib" id="thm" aria-label="${t('options')}">${ic('i-dots')}</button></header>`;
    $('#ghd').onclick = $('#thm').onclick = groupMenu;
  };
  const groupMenu = () => {
    const b = openSheet(`<h3>${esc(chat.name)}</h3><div class="list">${chat.members.map((u) => `<div class="li">${av(u, 36)}<a class="t grow" href="#/u/${esc(u.username)}">${nameTag(u)}</a>${chat.owner && u.id !== S.me.id ? `<button class="btn sm" data-rm="${u.id}">${t('remove')}</button>` : ''}</div>`).join('')}</div>
      <div class="list"><button class="menu-li" data-g="add">${ic('i-plus')}<span class="grow">${t('group_add')}</span></button><button class="menu-li" data-g="name">${ic('i-text')}<span class="grow">${t('group_rename')}</span></button>
      <button class="menu-li" data-g="mute">${ic(chat.muted ? 'i-sound' : 'i-mute')}<span class="grow">${chat.muted ? t('group_unmute') : t('group_mute')}</span></button><button class="menu-li red" data-g="leave">${ic('i-back')}<span class="grow">${t('group_leave')}</span></button></div>`);
    b.onclick = async (e) => {
      const rm = e.target.closest('[data-rm]'), g = e.target.closest('[data-g]')?.dataset.g;
      try {
        if (rm) { await api(`/api/chats/${id}/settings`, { method: 'POST', body: { remove: Number(rm.dataset.rm) } }); closeSheet(); await reload(); }
        if (g === 'add') { closeSheet(); pickPeople({ title: t('group_add'), button: t('add') }, async (ids) => { await api(`/api/chats/${id}/members`, { method: 'POST', body: { members: ids } }); await reload(); }); }
        if (g === 'name') { const s2 = openSheet(`<h3>${t('group_rename')}</h3><div class="body"><input class="input" id="gn2" maxlength="50" value="${esc(chat.name)}" style="margin-bottom:8px"><button class="btn primary block" id="gn2ok">${t('save')}</button></div>`);
          s2.querySelector('#gn2ok').onclick = async () => { const v = s2.querySelector('#gn2').value.trim(); if (!v) return; try { await api(`/api/chats/${id}/settings`, { method: 'POST', body: { name: v } }); closeSheet(); await reload(); } catch (err) { toast(errText(err)); } }; }
        if (g === 'mute') { await api(`/api/chats/${id}/settings`, { method: 'POST', body: { muted: !chat.muted } }); closeSheet(); await reload(); }
        if (g === 'leave' && await confirmSheet(t('group_leave'), t('group_leave_q'), t('leave'))) { await api(`/api/chats/${id}/leave`, { method: 'POST' }); go('/messages'); }
      } catch (err) { toast(errText(err)); }
    };
  };
  const poll = async () => {
    try { const r = await api(`/api/chats/${id}?after=${lastId}`); const changed = !chat || chat.name !== r.chat.name || chat.count !== r.chat.count; chat = r.chat; if (changed) head();
      if (r.messages.length || first) draw(r.messages); first = false; refreshBadges(); } catch (e) { if (first) { $('#msgs').innerHTML = empty('i-users', t('not_found'), ''); $('#mf').remove(); } }
  };
  const reload = async () => { chat = null; await poll(); };
  await poll();
  const timer = setInterval(poll, 4000);
  $('#mf') && ($('#mf').onsubmit = async (e) => {
    e.preventDefault(); const inp = $('#mt'); const v = inp.value.trim(); if (!v) return; inp.value = '';
    try { await api(`/api/chats/${id}/messages`, { method: 'POST', body: { text: v } }); await poll(); } catch (err) { inp.value = v; toast(errText(err)); }
  });
  return () => clearInterval(timer);
});
route(/^\/messages\/(\d+)$/, async (uid) => {
  shell(`<div id="th">${topbar('…')}</div><div class="chat"><div class="msgs" id="msgs"><div class="spin"></div></div><form class="composer" id="mf"><input class="input" id="mt" maxlength="2000" placeholder="${t('message_placeholder')}" autocomplete="off" aria-label="${t('message')}"><button>${t('send')}</button></form></div>`);
  let lastId = 0, first = true, timer;
  const draw = (msgs) => {
    const box = $('#msgs'); if (first) box.innerHTML = '';
    let lastT = Number(box.dataset.lt || 0);
    for (const m of msgs) {
      if (m.createdAt - lastT > 3600e3) box.insertAdjacentHTML('beforeend', `<div class="msg-time">${esc(new Date(m.createdAt).toLocaleString(S.lang, { weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }))}</div>`);
      lastT = m.createdAt;
      if (m.post) box.insertAdjacentHTML('beforeend', `<div class="msg-post ${m.mine ? 'me' : ''}">${m.post.gone ? `<div class="msg muted">${t('post_gone')}</div>` : `<a class="shared-card" href="#/p/${m.post.id}"><div class="sc-head">${av(m.post.user, 24)}<b>${esc(m.post.user.username)}</b></div>${m.post.thumb ? `<div class="sc-img">${`<img src="${esc(m.post.thumb)}" alt="" loading="lazy">`}${m.post.isVideo ? `<span class="sc-play">${ic('i-reels')}</span>` : ''}</div>` : ''}${m.post.caption ? `<small>${esc(m.post.caption)}</small>` : ''}</a>`}</div>`);
      if (m.text) box.insertAdjacentHTML('beforeend', `<div class="msg ${m.mine ? 'me' : ''}" ${m.mine ? '' : `data-mid="${m.id}"`}>${richText(m.text)}</div>`);
      lastId = Math.max(lastId, m.id);
    }
    box.dataset.lt = lastT;
    if (msgs.length || first) box.scrollTop = box.scrollHeight;
  };
  const poll = async () => {
    try {
      const r = await api(`/api/messages/${uid}?after=${lastId}`);
      if (first) {
        $('#th').innerHTML = `<header class="topbar"><button class="ib" data-a="back">${ic('i-back')}</button><a class="row grow" href="#/u/${esc(r.user.username)}">${av(r.user, 32)}${nameTag(r.user)}</a>${r.streak?.days >= 2 ? `<span class="streak ${r.streak.atRisk ? 'risk' : ''}" title="${t('streak_days', { n: r.streak.days })}">🔥${r.streak.days}${r.streak.atRisk ? '⏳' : ''}</span>` : ''}<button class="ib" id="thm" aria-label="${t('options')}">${ic('i-dots')}</button></header>`;
        $('#thm').onclick = () => { const b = openSheet(`<div class="list"><a class="menu-li" href="#/u/${esc(r.user.username)}">${t('view_profile')}</a><button class="menu-li red" data-m="rep">${t('report')}</button><button class="menu-li red" data-m="blk">${t('block_user', { u: r.user.username })}</button></div>`);
          b.onclick = (e) => { const m = e.target.closest('[data-m]')?.dataset.m; if (m === 'rep') reportSheet('user', r.user.id); if (m === 'blk') { closeSheet(); blockUser(r.user); } }; };
        if (!r.canMessage) { $('#mf').innerHTML = `<p class="muted small center grow">${t('cannot_message')}</p>`; }
        if (!r.messages.length) $('#msgs').innerHTML = `<div class="empty">${av(r.user, 80)}<h2>${esc(r.user.displayName)}</h2><p>@${esc(r.user.username)}</p></div>`;
      }
      if (r.messages.length || first) { if (first && !r.messages.length) { first = false; return; } draw(r.messages); }
      first = false;
      refreshBadges();
    } catch {}
  };
  await poll();
  timer = setInterval(poll, 4000);
  $('#msgs').addEventListener('click', (e) => { const m = e.target.closest('[data-mid]'); if (m) { const b = openSheet(`<div class="list"><button class="menu-li red" data-m="rep">${ic('i-shield')}${t('report_message')}</button><button class="menu-li" data-a="close-sheet">${t('cancel')}</button></div>`); b.onclick = (ev) => { if (ev.target.closest('[data-m=rep]')) reportSheet('message', Number(m.dataset.mid)); }; } });
  $('#mf').onsubmit = async (e) => {
    e.preventDefault(); const inp = $('#mt'); const v = inp.value.trim(); if (!v) return; inp.value = '';
    try { await api('/api/messages/' + uid, { method: 'POST', body: { text: v } }); if ($('#msgs .empty')) { $('#msgs').innerHTML = ''; } await poll(); } catch (err) { inp.value = v; toast(errText(err)); }
  };
  return () => clearInterval(timer);
});

// ---------------------------------------------------------------- EUROPE MAP
// Where is Kring posting? Countries colour by the number of posts in the last 30 days; tap one to see its posts.
route(/^\/map$/, async () => {
  const v = shell(topbar(t('map_title')) + `<div class="map-wrap"><div class="map-box" id="mapbox"><div class="spin"></div></div><div class="map-top" id="maptop"></div><div id="mapsel"><p class="muted small center pad">${t('map_hint')}</p></div></div>`, { wide: true });
  const [geo, data] = await Promise.all([S.geo || fetch('/europe.json').then((r) => r.json()), api('/api/map')]); S.geo = geo;
  const counts = new Map(data.countries.map((c) => [c.code, c.posts])), max = Math.max(1, ...counts.values());
  $('#mapbox').innerHTML = `<svg viewBox="0 0 ${geo.w} ${geo.h}" class="eu-map" role="img" aria-label="${t('map_title')}">${Object.entries(geo.c).map(([code, d]) => { const n = counts.get(code) || 0;
    return `<path d="${d}" data-cc="${code}" class="${n ? 'has' : ''}" style="--a:${n ? (0.25 + 0.75 * Math.sqrt(n / max)).toFixed(2) : 0}"><title>${esc(countryName(code))}: ${n}</title></path>`; }).join('')}</svg>
    <div class="map-legend"><span>${t('map_less')}</span><i></i><span>${t('map_more')}</span></div>`;
  $('#maptop').innerHTML = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => `<button class="chip" data-cc="${c}">${flag(c, 16)} ${esc(countryName(c))} · ${nf(n)}</button>`).join('');
  const pick = async (code) => {
    $$('.eu-map path.on').forEach((p) => p.classList.remove('on')); $(`.eu-map path[data-cc="${code}"]`)?.classList.add('on');
    $('#mapsel').innerHTML = `<div class="map-head">${flag(code, 28)}<div class="grow"><b>${esc(countryName(code))}</b><small class="muted">${t('map_posts', { n: nf(counts.get(code) || 0) })}</small></div></div><div class="spin"></div>`;
    try { const r = await api('/api/map/' + code); $('#mapsel .spin')?.remove(); $('#mapsel').insertAdjacentHTML('beforeend', r.posts.length ? `<div class="grid3">${r.posts.map(gridCell).join('')}</div>` : `<p class="muted small center pad">${t('map_empty')}</p>`); $('#mapsel').scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { toast(errText(e)); }
  };
  v.addEventListener('click', (e) => { const c = e.target.closest('[data-cc]'); if (c) pick(c.dataset.cc); });
});

// ---------------------------------------------------------------- TRANSLATE
// "See translation" under captions and comments that look like another language (a quick word check; the AI translates).
const LANG_WORDS = { nl: 'de het een en van is dat niet ik je we zijn op met voor maar ook wat dit naar mijn', en: 'the and is are you to of in it that this with my for was have not what so', de: 'der die das und ist ich nicht ein eine mit sie es auf für zu den auch mein wir', fr: 'le la les et est je pas un une avec des que du en pour sur mon il nous', es: 'el la los las y es de que en un una con por para mi no lo muy', it: 'il la di che e un una per non sono mi con del della gli anche', pl: 'i w nie na to jest się że z do jak co ale tak mój', pt: 'o a os as e de que em um uma com não para meu muito' };
const LW = Object.fromEntries(Object.entries(LANG_WORDS).map(([k, v]) => [k, new Set(v.split(' '))]));
function guessLang(text) {
  const w = String(text).toLowerCase().replace(/[#@][\p{L}\p{N}_.]+/gu, ' ').split(/[^\p{L}]+/u).filter(Boolean); if (w.length < 3) return null;
  let best = null, score = 0; for (const [k, set] of Object.entries(LW)) { const s = w.filter((x) => set.has(x)).length; if (s > score) { best = k; score = s; } }
  return score >= 1 ? best : null;
}
const trBtn = (text) => { const l = guessLang(text); return l && l !== S.lang ? `<button class="tr-btn" data-tr>${t('see_translation')}</button>` : ''; };
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-tr]'); if (!b) return; e.stopPropagation();
  const cap = b.previousElementSibling?.classList.contains('cap') ? b.previousElementSibling : b.parentElement.querySelector('.cap');
  if (!cap) return;
  if (b.dataset.orig) { cap.innerHTML = b.dataset.orig; delete b.dataset.orig; b.textContent = t('see_translation'); return; }
  const strong = cap.querySelector(':scope > a:first-child'); const prefix = strong ? strong.outerHTML + ' ' : '';
  const text = (strong ? cap.textContent.slice(strong.textContent.length) : cap.textContent).trim();
  b.disabled = true; b.textContent = t('translating');
  try { const r = await api('/api/translate', { method: 'POST', body: { text, to: S.lang } }); b.dataset.orig = cap.innerHTML; cap.innerHTML = prefix + richText(r.text); b.textContent = t('see_original'); }
  catch (err) { b.textContent = t('see_translation'); toast(errText(err)); } finally { b.disabled = false; }
}, true);

// ---------------------------------------------------------------- CREATOR STATISTICS
route(/^\/stats$/, async () => {
  shell(topbar(t('stats_title')) + `<div id="stv"><div class="spin"></div></div>`, { wide: true });
  let days = 28;
  const draw = async () => {
    const r = await api('/api/me/stats?days=' + days);
    const maxV = Math.max(1, ...r.daily.map((d) => d.views)), sorted = [...r.posts].sort((a, b) => b.views - a.views);
    const kpi = (v, label, sub = '') => `<div class="kpi"><b>${nf(v)}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    $('#stv').innerHTML = `<div class="pad"><div class="seg" style="max-width:320px">${[7, 28, 90].map((d) => `<button data-days="${d}" class="${d === days ? 'on' : ''}">${t('stats_days', { n: d })}</button>`).join('')}</div></div>
      <div class="kpis" style="padding:0 16px">${kpi(r.reach, t('stats_reach'), t('stats_reach_sub'))}${kpi(r.totals.views, t('stats_views'))}${kpi(r.profileVisits, t('stats_visits'))}${kpi(r.newFollowers, t('stats_new_followers'), t('stats_total', { n: nf(r.followers) }))}${kpi(r.totals.likes, t('likes'))}${kpi(r.totals.saves, t('stats_saves'))}${kpi(r.totals.shares, t('stats_shares'))}${kpi(r.totals.comments, t('comments'))}</div>
      <div class="card"><h4>${t('stats_views_per_day')}</h4><div class="st-chart">${r.daily.map((d) => `<div title="${d.day}: ${d.views}"><i style="height:${Math.round((d.views / maxV) * 100)}%"></i></div>`).join('')}</div><div class="st-axis"><span>${r.daily[0]?.day || ''}</span><span>${r.daily.at(-1)?.day || ''}</span></div></div>
      ${r.topCountries.length ? `<div class="card"><h4>${t('stats_countries')}</h4>${r.topCountries.map((c) => `<div class="ar-bar"><span class="ar-l">${flag(c.code, 16)} ${esc(countryName(c.code))}</span><span class="ar-track"><i style="width:${Math.round((c.people / r.topCountries[0].people) * 100)}%"></i></span><b>${nf(c.people)}</b><em></em></div>`).join('')}</div>` : ''}
      <div class="card"><h4>${t('stats_posts')}</h4>${sorted.length ? `<div class="st-posts">${sorted.map((p) => `<button class="st-post" data-sp="${p.id}"><span class="st-th">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : ''}${p.kind === 'reel' ? ic('i-play') : ''}</span>
        <span class="grow"><b>${nf(p.views)} ${t('stats_views').toLowerCase()}</b><small>${p.kind === 'reel' ? t('stats_avg_watch', { s: p.avgWatchS }) + ' · ' + t('stats_completion', { p: p.completion }) : ''}${p.kind === 'reel' ? ' · ' : ''}♥ ${nf(p.likes)} · 💬 ${nf(p.comments)} · 🔖 ${nf(p.saves)}</small><small class="muted">${esc(p.caption || '')} · ${esc(ago(p.createdAt))}</small></span></button>`).join('')}</div>` : `<p class="muted small">${t('stats_no_posts')}</p>`}</div>
      <p class="hint pad">${t('stats_note')}</p>`;
  };
  await draw();
  $('#stv').addEventListener('click', async (e) => { const d = e.target.closest('[data-days]'); if (d) { days = Number(d.dataset.days); await draw(); } const sp = e.target.closest('[data-sp]'); if (sp) postStats(sp.dataset.sp); });
});
async function postStats(id) {
  let p; try { p = await api(`/api/posts/${id}/stats`); } catch (e) { return toast(errText(e)); }
  const row = (k, v) => `<div class="kpi"><b>${v}</b><span>${k}</span></div>`;
  openSheet(`<h3>${t('stats_post')}</h3><div class="body"><div class="row" style="gap:12px;margin-bottom:12px">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:12px">` : ''}<div class="grow"><small class="muted">${esc(p.caption || '')}</small><br><small class="muted">${esc(dateStr(p.createdAt))}</small></div></div>
    <div class="kpis tight">${row(t('stats_views'), nf(p.views))}${p.kind === 'reel' ? row(t('stats_avg'), p.avgWatchS + ' s') + row(t('stats_full'), p.completion + '%') + row(t('stats_skipped'), p.skips + '%') + row(t('stats_rewatches'), nf(p.rewatches)) : ''}${row(t('likes'), nf(p.likes))}${row(t('comments'), nf(p.comments))}${row(t('stats_saves'), nf(p.saves))}${row(t('stats_shares'), nf(p.shares))}${row(t('stats_reposts'), nf(p.reposts))}</div>
    <a class="btn block" href="#/p/${p.id}" style="margin-top:12px">${t('view_post')}</a></div>`);
}

// ---------------------------------------------------------------- SPIN EDITOR
// Trim (start/end) and speed. The video file stays the same: the settings are saved with the spin and used when it plays.
function spinEditor(url, meta, cur, onDone) {
  const dur = Math.max(1, meta?.duration || 10), st = { start: 0, end: dur, speed: 1, ...(cur || {}) }; if (!st.end) st.end = dur;
  const b = openSheet(`<h3>${t('spin_edit')}</h3><div class="body"><div class="se-prev"><video src="${url}" playsinline muted autoplay loop></video></div>
    <div class="se-trim"><div class="se-sel"></div><input type="range" id="se0" min="0" max="${dur}" step="0.1" value="${st.start}" aria-label="${t('spin_start')}"><input type="range" id="se1" min="0" max="${dur}" step="0.1" value="${st.end}" aria-label="${t('spin_end')}"></div>
    <div class="row small muted" style="justify-content:space-between"><span id="sel0"></span><b id="selen"></b><span id="sel1"></span></div>
    <h5 style="margin:14px 0 6px">${t('spin_speed')}</h5><div class="seg">${[0.5, 1, 1.5, 2].map((x) => `<button data-sp="${x}" class="${st.speed === x ? 'on' : ''}">${x}×</button>`).join('')}</div>
    <div class="row" style="gap:8px;margin-top:16px"><button class="btn grow" id="sereset">${t('reset')}</button><button class="btn primary grow" id="seok">${t('done')}</button></div></div>`);
  const v = b.querySelector('video'), s0 = b.querySelector('#se0'), s1 = b.querySelector('#se1');
  const fmt = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}.${Math.floor((x * 10) % 10)}`;
  const paint = () => { b.querySelector('.se-sel').style.cssText = `left:${(st.start / dur) * 100}%;right:${100 - (st.end / dur) * 100}%`; b.querySelector('#sel0').textContent = fmt(st.start); b.querySelector('#sel1').textContent = fmt(st.end); b.querySelector('#selen').textContent = t('spin_length', { s: ((st.end - st.start) / st.speed).toFixed(1) }); v.playbackRate = st.speed; b.querySelectorAll('[data-sp]').forEach((x) => x.classList.toggle('on', Number(x.dataset.sp) === st.speed)); };
  s0.oninput = () => { st.start = Math.min(Number(s0.value), st.end - 1); s0.value = st.start; v.currentTime = st.start; paint(); };
  s1.oninput = () => { st.end = Math.max(Number(s1.value), st.start + 1); s1.value = st.end; v.currentTime = Math.max(st.start, st.end - 1.5); paint(); };
  v.ontimeupdate = () => { if (v.currentTime >= st.end || v.currentTime < st.start - 0.3) v.currentTime = st.start; };
  b.onclick = (e) => { const sp = e.target.closest('[data-sp]'); if (sp) { st.speed = Number(sp.dataset.sp); paint(); }
    if (e.target.closest('#sereset')) { st.start = 0; st.end = dur; st.speed = 1; s0.value = 0; s1.value = dur; paint(); }
    if (e.target.closest('#seok')) { closeSheet(); const edited = st.start > 0.05 || st.end < dur - 0.05 || st.speed !== 1; onDone(edited ? { start: st.start, end: st.end < dur - 0.05 ? st.end : 0, speed: st.speed } : null); } };
  paint();
}
// Playback of edited spins: start at the trim point, loop at the end point, play at the chosen speed.
const editOf = (v) => { try { return v.dataset.edit ? JSON.parse(v.dataset.edit) : null; } catch { return null; } };
document.addEventListener('loadedmetadata', (e) => { const v = e.target, ed = v.tagName === 'VIDEO' && editOf(v); if (!ed) return; v.playbackRate = ed.speed || 1; if (ed.start) v.currentTime = ed.start; }, true);
document.addEventListener('play', (e) => { const v = e.target, ed = v.tagName === 'VIDEO' && editOf(v); if (ed) v.playbackRate = ed.speed || 1; }, true);
document.addEventListener('timeupdate', (e) => { const v = e.target, ed = v.tagName === 'VIDEO' && editOf(v); if (!ed) return; const s = ed.start || 0, en = ed.end || v.duration;
  if (v.currentTime >= en - 0.05 || v.currentTime < s - 0.5) { v.currentTime = s; if (v.currentTime >= en - 0.05 && !v.loop) v.pause(); } }, true);

// ---------------------------------------------------------------- CALM MODE
// Optional daily time limit and break reminders. Time is counted only on this device, only while Kring is open and visible.
const calm = { get: () => { try { return JSON.parse(localStorage.getItem('kring-calm') || '{}'); } catch { return {}; } }, set: (v) => { try { localStorage.setItem('kring-calm', JSON.stringify(v)); } catch {} } };
const todayKey = () => new Date().toISOString().slice(0, 10);
let calmActive = Date.now();
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, () => { calmActive = Date.now(); }, { passive: true, capture: true }));
setInterval(() => {
  if (document.hidden || !S.me || Date.now() - calmActive > 90e3) return; // only count real use
  const c = calm.get(); if (!c.limit && !c.breakMin) return;
  if (c.day !== todayKey()) { c.day = todayKey(); c.used = 0; c.extra = 0; c.sinceBreak = 0; c.limitShown = false; }
  c.used = (c.used || 0) + 15; c.sinceBreak = (c.sinceBreak || 0) + 15; calm.set(c);
  if (document.querySelector('.calm')) return;
  if (c.limit && c.used >= (c.limit + (c.extra || 0)) * 60) calmScreen('limit', c);
  else if (c.breakMin && c.sinceBreak >= c.breakMin * 60) calmScreen('break', c);
}, 15000);
function calmScreen(kind, c) {
  const box = document.createElement('div'); box.className = 'calm';
  box.innerHTML = `<div class="calm-card"><div class="calm-em">${kind === 'limit' ? '🌙' : '🌿'}</div><h2>${t(kind === 'limit' ? 'calm_limit_title' : 'calm_break_title')}</h2>
    <p>${t(kind === 'limit' ? 'calm_limit_text' : 'calm_break_text', { m: Math.round((c.used || 0) / 60) })}</p>
    <button class="btn primary block" data-c="ok">${t(kind === 'limit' ? 'calm_close_app' : 'calm_take_break')}</button><button class="btn block" data-c="more" style="margin-top:8px">${t(kind === 'limit' ? 'calm_15_more' : 'calm_continue')}</button></div>`;
  document.body.appendChild(box);
  box.onclick = (e) => { const k = e.target.closest('[data-c]')?.dataset.c; if (!k) return; const x = calm.get(); x.sinceBreak = 0;
    if (kind === 'limit' && k === 'more') x.extra = (x.extra || 0) + 15; calm.set(x); box.remove();
    if (k === 'ok') { $$('video').forEach((v) => v.pause()); if (kind === 'limit') go('/settings/calm'); } };
}
route(/^\/settings\/calm$/, () => {
  const c = calm.get(), used = c.day === todayKey() ? Math.round((c.used || 0) / 60) : 0;
  const opts = (name, list, val) => `<div class="seg">${list.map((m) => `<button data-${name}="${m}" class="${(val || 0) === m ? 'on' : ''}">${m ? t('calm_min', { n: m }) : t('off')}</button>`).join('')}</div>`;
  const v = shell(topbar(t('calm_title')) + `<div class="pad"><div class="card calm-hero"><span>🌿</span><div><b>${t('calm_today', { m: used })}</b><small class="muted">${t('calm_intro')}</small></div></div>
    <h4>${t('calm_limit')}</h4><p class="muted small">${t('calm_limit_sub')}</p>${opts('lim', [0, 30, 60, 90, 120], c.limit)}
    <h4 style="margin-top:22px">${t('calm_break')}</h4><p class="muted small">${t('calm_break_sub')}</p>${opts('brk', [0, 20, 30, 45], c.breakMin)}
    <p class="hint" style="margin-top:22px">${t('calm_note')}</p></div>`);
  v.addEventListener('click', (e) => { const l = e.target.closest('[data-lim]'), b = e.target.closest('[data-brk]'); if (!l && !b) return; const x = calm.get();
    if (l) x.limit = Number(l.dataset.lim); if (b) x.breakMin = Number(b.dataset.brk); x.sinceBreak = 0; calm.set(x); render(); toast(t('saved')); });
});

// ---------------------------------------------------------------- ALBUMS
route(/^\/albums$/, async () => {
  shell(topbar(t('shared_albums'), { right: `<button class="ib" id="na" aria-label="${t('new_album')}">${ic('i-plus')}</button>` }) + '<div id="av"><div class="spin"></div></div>');
  const { albums } = await api('/api/albums');
  $('#av').innerHTML = `<div class="card" style="background:var(--grad);color:#fff;border:0"><h4>${t('albums_intro_title')}</h4><p style="margin:0 0 12px;opacity:.95">${t('albums_intro')}</p>
      <div class="row wrap"><button class="btn" style="background:#fff;color:#111" id="na2">${t('new_album')}</button><button class="btn" style="background:rgba(255,255,255,.2);color:#fff" id="ja">${t('join_album')}</button></div></div>
    ${albums.length ? `<div class="grid3" style="padding:0 16px;gap:10px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${albums.map((a) => `<a href="#/albums/${a.id}" style="display:grid;gap:6px"><span class="cell" style="aspect-ratio:1;border-radius:14px;overflow:hidden;background:var(--bg2);display:grid;place-items:center">${a.cover ? `<img src="${esc(a.cover)}" alt="" style="width:100%;height:100%;object-fit:cover">` : ic('i-album')}</span><b>${esc(a.title)}</b><small class="muted">${t('n_items', { n: a.count })} · ${t('n_members', { n: a.members })}</small></a>`).join('')}</div>` : ''}`;
  const create = () => { const b = openSheet(`<h3>${t('new_album')}</h3><div class="body"><label class="field"><span>${t('album_title')}</span><input class="input" id="at" maxlength="60" placeholder="${t('album_title_ph')}" autofocus></label><button class="btn primary block" id="ac">${t('create')}</button></div>`);
    b.querySelector('#ac').onclick = async () => { try { const r = await api('/api/albums', { method: 'POST', body: { title: $('#at').value } }); closeSheet(); go('/albums/' + r.id); } catch (e) { toast(errText(e)); } }; };
  $('#na').onclick = create; $('#na2').onclick = create;
  $('#ja').onclick = () => { const b = openSheet(`<h3>${t('join_album')}</h3><div class="body"><label class="field"><span>${t('album_code')}</span><input class="input" id="jc" maxlength="12" style="text-transform:uppercase;letter-spacing:.15em;font-weight:700" autofocus></label><button class="btn primary block" id="jb">${t('join')}</button></div>`);
    b.querySelector('#jb').onclick = async () => { try { const r = await api('/api/albums/join', { method: 'POST', body: { code: $('#jc').value } }); closeSheet(); go('/albums/' + r.id); } catch (e) { toast(errText(e)); } }; };
});
route(/^\/albums\/(\d+)$/, async (id) => {
  shell(topbar(t('album')) + '<div id="alv"><div class="spin"></div></div>');
  let d; try { d = await api('/api/albums/' + id); } catch { $('#alv').innerHTML = empty('i-album', t('not_found'), ''); return; }
  const a = d.album;
  $('#view h1').textContent = a.title;
  $('#alv').innerHTML = `<div class="pad"><div class="row" style="margin-bottom:10px">${d.members.slice(0, 6).map((m) => av(m, 30)).join('')}<span class="muted small">${t('n_members', { n: d.members.length })}</span></div>
      <div class="card" style="margin:0 0 12px"><div class="row"><div class="grow"><small class="muted">${t('album_code')}</small><div style="font-size:24px;font-weight:800;letter-spacing:.18em">${esc(a.code)}</div></div><button class="btn sm" id="cc">${t('copy')}</button></div><small class="muted">${t('album_code_hint')}</small></div>
      <div class="row wrap"><a class="btn primary grow" href="#/create?album=${a.id}">${ic('i-plus')}${t('add_to_album')}</a><button class="btn grow" id="rc">${ic('i-play')}${t('make_recap')}</button></div></div>
    ${d.posts.length ? `<div class="grid3">${d.posts.map(gridCell).join('')}</div>` : empty('i-album', t('album_empty'), t('album_empty_text'))}
    <div class="pad"><button class="btn danger block" id="al">${a.mine ? t('delete_album') : t('leave_album')}</button></div>`;
  $('#cc').onclick = async () => { try { await navigator.clipboard.writeText(a.code); toast(t('copied')); } catch { toast(a.code); } };
  $('#rc').onclick = async () => { try { playRecap(await api(`/api/albums/${a.id}/recap`)); } catch (e) { toast(errText(e)); } };
  $('#al').onclick = async () => { if (await confirmSheet(a.mine ? t('delete_album') : t('leave_album'), a.mine ? t('delete_album_q') : t('leave_album_q'), a.mine ? t('delete') : t('leave'))) { await api('/api/albums/' + a.id, { method: 'DELETE' }); go('/albums'); } };
});

// ---------------------------------------------------------------- SETTINGS
route(/^\/settings$/, async () => {
  const me = S.me;
  const li = (href, icon, label, sub = '', cls = '') => `<a class="menu-li ${cls}" href="${href}">${ic(icon)}<span class="grow">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></a>`;
  shell(topbar(t('settings')) + `
    ${me.role !== 'user' ? `<div class="sect">Kring HQ</div>${li('#/hq', 'i-hq', 'Kring HQ', t('hq_sub'))}` : ''}
    <div class="sect">${t('your_account')}</div>
    ${S.config?.mail && !me.emailVerified ? `<div class="nudge"><div class="grow"><b>${t('email_unconfirmed')}</b><small>${esc(me.email)}</small></div><button class="btn sm primary" id="cfsend">${t('email_send_again')}</button></div>` : ''}
    <div class="acc-card">${av(me, 44)}<span class="grow"><b>@${esc(me.username)}</b><small>${t('acc_switch_sub')}</small></span><button class="btn sm primary" data-accounts>${ic('i-users')} ${t('acc_switch_btn')}</button></div>
    ${li('#/settings/invite', 'i-send', t('inv_title'), t('inv_sub'))}
    ${li('#/settings/edit', 'i-users', t('edit_profile'))}
    <label class="menu-li">${ic('i-bot')}<span class="grow">${t('hide_ai')}<small>${t('hide_ai_sub')}</small></span><span class="switch"><input type="checkbox" id="hideai" ${me.hideAi ? 'checked' : ''}><i></i></span></label>
    <label class="menu-li">${ic('i-flag')}<span class="grow">${t('less_politics')}<small>${t('less_politics_sub')}</small></span><span class="switch"><input type="checkbox" id="lesspol" ${me.lessPolitics ? 'checked' : ''}><i></i></span></label>
    <label class="menu-li">${ic('i-users')}<span class="grow">${t('account_type')}<small>${t('account_type_sub')}</small></span><select class="input" id="acct" style="width:auto;min-height:38px">${[['', 'person'], ['business', 'business'], ['political', 'political']].map(([v, k]) => `<option value="${v}" ${(me.accountLabel || '') === v ? 'selected' : ''}>${t('acct_' + k)}</option>`).join('')}</select></label>
    <label class="menu-li">${ic('i-at')}<span class="grow">${t('who_can_tag')}<small>${t('who_can_tag_sub')}</small></span><select class="input" id="atag" style="width:auto;min-height:38px">${['everyone', 'following', 'nobody'].map((k) => `<option value="${k}" ${(me.allowTags || 'everyone') === k ? 'selected' : ''}>${t('tag_' + k)}</option>`).join('')}</select></label>
    <label class="menu-li">${ic('i-lock')}<span class="grow">${t('private_account')}<small>${t('private_sub')}</small></span><span class="switch"><input type="checkbox" id="priv" ${me.private ? 'checked' : ''}><i></i></span></label>
    <label class="menu-li">${ic('i-reels')}<span class="grow">${t('chrono_feed')}<small>${t('chrono_feed_sub')}</small></span><span class="switch"><input type="checkbox" id="chrono" ${me.chronoFeed ? 'checked' : ''}><i></i></span></label>
    ${li('#/stats', 'i-grid', t('stats_title'), t('stats_sub'))}
    ${li('#/settings/calm', 'i-sun', t('calm_title'), t('calm_sub'))}
    ${li('#/map', 'i-globe', t('map_title'), t('map_sub'))}
    ${li('#/settings/circles', 'i-ring', t('circles'), t('circles_sub'))}
    ${li('#/albums', 'i-album', t('shared_albums'))}
    ${li('#/u/' + me.username + '?tab=saved', 'i-save', t('saved'))}
    ${li('#/settings/blocked', 'i-shield', t('blocked_accounts'))}
    <div class="sect">${t('app')}</div>
    <label class="menu-li">${ic('i-globe')}<span class="grow">${t('language')}</span><select class="input" id="lang" style="width:auto;min-height:38px">${Object.entries(LANG_NAMES).map(([k, n]) => `<option value="${k}" ${S.lang === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="menu-li">${ic('i-sun')}<span class="grow">${t('appearance')}</span><span class="seg" style="width:220px">${['system', 'light', 'dark'].map((k) => `<button data-a="theme" data-v="${k}" class="${LS.get('kring-theme', 'system') === k ? 'on' : ''}">${t('theme_' + k)}</button>`).join('')}</span></div>
    <button class="menu-li" id="cookies">${ic('i-shield')}<span class="grow">${t('cookie_settings')}<small>${t('cookie_settings_sub')}</small></span></button>
    <div class="sect">${t('more')}</div>
    ${li('#/settings/verify', 'i-check', t('request_verification'), me.verified ? t('you_are_verified') : '')}
    ${li('#/settings/plus', 'i-star', 'Kring+', me.plus ? t('plus_active') : t('plus_sub'))}
    ${li('#/help', 'i-bot', t('help'), t('help_sub'))}
    ${li('#/legal/rules', 'i-users', t('community_rules'))}
    ${li('#/legal/privacy', 'i-lock', t('privacy_policy'))}
    ${li('#/legal/terms', 'i-shield', t('terms'))}
    <div class="sect">${t('security')}</div>
    ${li('#/settings/password', 'i-lock', t('change_password'))}
    ${li('#/settings/2fa', 'i-shield', t('twofa_title'), S.me.twoFactor ? t('twofa_on') : t('twofa_off_short'))}
    ${li('#/settings/sessions', 'i-globe', t('sessions_title'), t('sessions_sub'))}
    ${li('#/settings/recovery', 'i-shield', t('recovery_title'), me.recoveryEmail || me.phone ? t('recovery_set') : t('recovery_missing'))}
    ${li('#/settings/data', 'i-globe', t('hosting_title'), t('hosting_sub'))}
    ${li('#/settings/interests', 'i-bot', t('interests_title'), t('interests_sub'))}
    ${li('#/settings/status', 'i-music', t('status_title'), t('status_sub'))}
    ${li('#/settings/highlights', 'i-star', t('highlights_title'), t('highlights_sub'))}
    ${li('#/settings/duos', 'i-users', t('duo_title'), t('duo_sub'))}
    ${li('#/settings/spotify', 'i-music', 'Spotify', t('spot_settings_sub'))}
    ${S.config?.discord ? `<button class="menu-li" id="dsc">${ic('i-discord')}<span class="grow">Discord<small>${t(me.discord ? 'discord_linked' : 'discord_link_sub')}</small></span></button>` : ''}
    <label class="menu-li">${ic('i-heart')}<span class="grow">${t('push_title')}<small>${t('push_sub')}</small></span><span class="switch"><input type="checkbox" id="pushsw" ${pushSupported() && Notification.permission === 'granted' && LS.get('kring-push', 1) ? 'checked' : ''}><i></i></span></label>
    ${isStandalone() ? '' : `<button class="menu-li" data-install>${ic('i-download')}<span class="grow">${t('download_app')}<small>${t('download_app_sub')}</small></span></button>`}
    <a class="menu-li" href="/api/me/export" download="kring-data.json">${ic('i-share')}<span class="grow">${t('download_data')}<small>${t('download_data_sub')}</small></span></a>
    <button class="menu-li" data-accounts>${ic('i-users')}<span class="grow">${t('acc_switch')}<small>${t('acc_switch_sub')}</small></span></button>
    <button class="menu-li" id="logout">${ic('i-logout')}<span class="grow">${t('logout')}</span></button>
    ${li('#/settings/delete', 'i-trash', t('delete_account'), '', 'red')}
    <p class="center muted small pad">Kring · ${t('made_in_europe')} 🇪🇺</p>`);
  $('#pushsw').onchange = async (e) => { if (e.target.checked) { if (!(await enablePush())) e.target.checked = false; } else { await disablePush(); toast(t('saved_settings')); } };
  const setPref = (id, key) => { $(id).onchange = async (e) => { try { await api('/api/me', { method: 'PATCH', body: { [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } }); await refreshMe(); toast(t('saved_settings')); } catch (err) { toast(errText(err)); } }; };
  $('#dsc')?.addEventListener('click', async () => { if (!me.discord) { location.href = '/api/auth/discord/start?link=1'; return; } if (await confirmSheet('Discord', t('discord_unlink_q'), t('discord_unlink'))) { await api('/api/me/discord', { method: 'DELETE' }); await refreshMe(); render(); } });
  if (S.query.get('ok') === 'discord') setTimeout(() => toast(t('discord_now_linked')), 300);
  if (S.query.get('err') === 'discord_taken') setTimeout(() => toast(t('discord_taken')), 300);
  $('#cfsend')?.addEventListener('click', async (e) => { try { const r = await api('/api/me/confirm-email', { method: 'POST' }); e.target.disabled = true; toast(r.sent ? t('email_sent') : t('err_error')); } catch (err) { toast(errText(err)); } });
  setPref('#hideai', 'hideAi'); setPref('#lesspol', 'lessPolitics'); setPref('#acct', 'accountLabel');
  $('#atag').onchange = async (e) => { try { await api('/api/me', { method: 'PATCH', body: { allowTags: e.target.value } }); S.me.allowTags = e.target.value; toast(t('saved_settings')); } catch (err) { toast(errText(err)); } };
  $('#priv').onchange = async (e) => { try { await api('/api/me', { method: 'PATCH', body: { private: e.target.checked } }); S.me.private = e.target.checked; toast(t('saved_settings')); } catch (err) { toast(errText(err)); } };
  $('#chrono').onchange = async (e) => { try { await api('/api/me', { method: 'PATCH', body: { chronoFeed: e.target.checked } }); S.me.chronoFeed = e.target.checked; toast(t('saved_settings')); } catch (err) { toast(errText(err)); } };
  $('#lang').onchange = async (e) => { setLang(e.target.value); try { await api('/api/me', { method: 'PATCH', body: { lang: e.target.value } }); S.me.lang = e.target.value; } catch {} render(); };
  $('#cookies').onclick = () => cookieSheet();
  $('#logout').onclick = async () => { const r = await api('/api/logout', { method: 'POST' }).catch(() => ({})); S.me = null; if (r.switched) { await refreshMe(); toast(t('acc_switched', { u: S.me?.username || '' })); } go('/'); render(); };
});
route(/^\/settings\/edit$/, async () => {
  const me = S.me;
  shell(topbar(t('edit_profile')) + `<div class="pad">
    <div class="field"><span>${t('banner')}</span><div class="banner-edit" id="bnp">${me.banner ? `<img src="${esc(me.banner)}" alt="">` : `<span class="muted small">${t('banner_empty')}</span>`}</div>
      <div class="row wrap"><label class="btn sm">${t('change_banner')}<input type="file" accept="image/*" id="bnf" hidden></label>${me.banner ? `<button class="btn sm danger" id="bnd">${t('remove_banner')}</button>` : ''}</div>
      <p class="hint" style="margin:6px 0 0">${t('ai_check_hint')}</p></div>
    <div class="row" style="gap:16px;margin-bottom:18px"><span id="avp">${av(me, 76)}</span><label class="btn">${t('change_photo')}<input type="file" accept="image/*" id="avf" hidden></label></div>
    <label class="field"><span>${t('display_name')}</span><input class="input" id="dn" maxlength="50" value="${esc(me.displayName)}"></label>
    <label class="field"><span>${t('username')}</span><input class="input" id="un" maxlength="30" value="${esc(me.username)}" ${me.verified ? 'disabled' : ''} autocapitalize="off"></label>
    ${me.verified ? `<p class="hint">${t('verified_rename')}</p>` : ''}
    <label class="field"><span>${t('bio')}</span><textarea class="input" id="bio" maxlength="160">${esc(me.bio || '')}</textarea></label>
    <div class="field"><span>${t('favorite_song')}</span><div class="row"><span class="grow" id="songv">${me.song ? musicChip(me.song) : `<span class="muted small">${t('no_song')}</span>`}</span><button class="btn sm" id="songb" type="button">${t(me.song ? 'change' : 'add')}</button></div></div>
    <label class="field"><span>${t('country')}</span><select class="input" id="ctry"><option value="">—</option>${countryOptions(me.country)}</select></label>
    <p class="hint">${t('country_hint')}</p>
    <div class="err" id="err"></div><button class="btn primary block" id="sv">${t('save_btn')}</button></div>`);
  $('#avf').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const out = await cropImage(f, { shape: 'circle', outW: 480, outH: 480 }); if (!out) return;
    const fd = new FormData(); fd.append('file', out, 'avatar.jpg'); const fr = await frameOf(out); if (fr) fd.append('frames', fr, 'frame.jpg');
    toast(t('ai_checking'));
    try { const r = await upload('/api/me/avatar', fd); S.me.avatar = r.avatar; $('#avp').innerHTML = av(S.me, 76); toast(t('saved_settings')); } catch (err) { toast(errText(err)); }
  };
  $('#bnf').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const out = await cropImage(f, { shape: 'banner', outW: 1500, outH: 500 }); if (!out) return;
    const fd = new FormData(); fd.append('file', out, 'banner.jpg'); const fr = await frameOf(out); if (fr) fd.append('frames', fr, 'frame.jpg');
    toast(t('ai_checking'));
    try { const r = await upload('/api/me/banner', fd); S.me.banner = r.banner; render(); toast(t('saved_settings')); } catch (err) { toast(errText(err)); }
  };
  $('#bnd')?.addEventListener('click', async () => { await api('/api/me/banner', { method: 'DELETE' }); S.me.banner = null; render(); });
  $('#songb').onclick = () => musicSheet({ sounds: false, current: S.me.song, title: t('favorite_song') }, async (m) => {
    try { await api('/api/me', { method: 'PATCH', body: { song: m } }); S.me.song = m; $('#songv').innerHTML = m ? musicChip(m) : `<span class="muted small">${t('no_song')}</span>`; toast(t('saved_settings')); } catch (err) { toast(errText(err)); }
  });
  $('#sv').onclick = async () => {
    try { await api('/api/me', { method: 'PATCH', body: { displayName: $('#dn').value, username: $('#un').value, bio: $('#bio').value, country: $('#ctry').value } }); await refreshMe(); toast(t('saved_settings')); go('/u/' + S.me.username); }
    catch (e) { $('#err').textContent = errText(e); }
  };
});
const countryOptions = (sel) => [...S.countries].map((c) => ({ c: c.code, n: countryName(c.code) })).sort((a, b) => a.n.localeCompare(b.n, S.lang)).map((x) => `<option value="${x.c}" ${sel === x.c ? 'selected' : ''}>${esc(x.n)}</option>`).join('');
route(/^\/settings\/circles$/, async () => {
  shell(topbar(t('circles')) + '<div id="cv"><div class="spin"></div></div>');
  const draw = async () => {
    const { circles } = await api('/api/circles');
    $('#cv').innerHTML = `<div class="card" style="background:var(--grad);color:#fff;border:0"><h4>${t('circles')}</h4><p style="margin:0">${t('circles_intro')}</p></div>
      <div class="pad row"><input class="input grow" id="cn" maxlength="40" placeholder="${t('circle_name_ph')}"><button class="btn primary" id="cadd">${t('create')}</button></div>
      ${circles.map((c) => `<div class="card"><div class="row"><h4 class="grow" style="margin:0">${ic('i-ring')} ${esc(c.name)}</h4><button class="ib" data-del="${c.id}" aria-label="${t('delete')}">${ic('i-trash')}</button></div>
        <div class="list" style="margin:8px -14px">${c.members.map((m) => `<div class="li">${av(m, 36)}<div class="t">${nameTag(m)}</div><button class="btn sm" data-rm="${c.id}:${m.id}">${t('remove')}</button></div>`).join('') || `<p class="muted small" style="padding:0 14px">${t('circle_empty')}</p>`}</div>
        <div class="row"><input class="input grow" data-addin="${c.id}" placeholder="${t('add_username')}" autocapitalize="off"><button class="btn" data-add="${c.id}">${t('add')}</button></div></div>`).join('')}`;
  };
  await draw();
  $('#cv').onclick = async (e) => {
    try {
      if (e.target.closest('#cadd')) { await api('/api/circles', { method: 'POST', body: { name: $('#cn').value } }); await draw(); }
      const d = e.target.closest('[data-del]'); if (d && (await confirmSheet(t('delete'), t('delete_circle_q'), t('delete')))) { await api('/api/circles/' + d.dataset.del, { method: 'DELETE' }); await draw(); }
      const r = e.target.closest('[data-rm]'); if (r) { const [c, u] = r.dataset.rm.split(':'); await api(`/api/circles/${c}/members/${u}`, { method: 'DELETE' }); await draw(); }
      const a = e.target.closest('[data-add]'); if (a) { await api(`/api/circles/${a.dataset.add}/members`, { method: 'POST', body: { username: $(`[data-addin="${a.dataset.add}"]`).value } }); await draw(); }
    } catch (err) { toast(err.code === 'not_found' ? t('user_not_found') : errText(err)); }
  };
});
route(/^\/settings\/blocked$/, async () => {
  shell(topbar(t('blocked_accounts')) + '<div id="bv"></div>');
  const { users } = await api('/api/blocked');
  $('#bv').innerHTML = users.length ? `<div class="list">${users.map((u) => `<div class="li">${av(u, 40)}<div class="t">${nameTag(u)}</div><button class="btn sm" data-ub="${u.id}">${t('unblock')}</button></div>`).join('')}</div>` : empty('i-shield', t('no_blocked'), '');
  $('#bv').onclick = async (e) => { const b = e.target.closest('[data-ub]'); if (b) { await api(`/api/users/${b.dataset.ub}/block`, { method: 'DELETE' }); b.closest('.li').remove(); } };
});
route(/^\/settings\/recovery$/, async () => {
  const me = S.me;
  shell(topbar(t('recovery_title')) + `<div class="pad"><p class="muted" style="margin-top:0">${t('recovery_tip')}</p>
    <label class="field"><span>${t('recovery_email')}</span><input class="input" type="email" id="re" value="${esc(me.recoveryEmail || '')}" placeholder="naam@proton.me"></label>
    <p class="hint">${t('recovery_email_hint')}</p>
    <label class="field"><span>${t('phone')}</span><input class="input" type="tel" id="ph" value="${esc(me.phone || '')}" placeholder="+31 6 12345678"></label>
    <p class="hint">${t('phone_hint')}</p>
    <div class="err" id="err"></div><button class="btn primary block" id="go">${t('save_btn')}</button></div>`);
  $('#go').onclick = async () => {
    try { await api('/api/me', { method: 'PATCH', body: { recoveryEmail: $('#re').value, phone: $('#ph').value } }); await refreshMe(); toast(t('saved_settings')); go('/settings'); }
    catch (e) { $('#err').textContent = errText(e); }
  };
});
route(/^\/settings\/spotify$/, async () => {
  shell(topbar('Spotify') + '<div class="pad" id="spv"><div class="spin"></div></div>');
  let st = { available: false }; try { st = await api('/api/spotify/status'); } catch {}
  if (S.query.get('err')) toast(t('spot_error')); if (S.query.get('ok')) toast(t('spot_connected'));
  $('#spv').innerHTML = !st.available ? `<p class="muted">${t('spot_unavailable')}</p>`
    : st.connected ? `<div class="eu-note"><p><b>${t('spot_linked_as', { n: esc(st.name || 'Spotify') })}</b></p><p>${t('spot_linked_text')}</p></div><button class="btn block danger" id="spoff">${t('spot_disconnect')}</button>`
    : `<p class="muted" style="margin-top:0">${t('spot_connect_text')}</p><button class="btn block spotify-btn" id="spon">${ic('i-music')} ${t('spot_connect')}</button><p class="hint">${t('spot_privacy')}</p>`;
  $('#spon')?.addEventListener('click', async () => { try { location.href = (await api('/api/spotify/connect', { method: 'POST' })).url; } catch (e) { toast(errText(e)); } });
  $('#spoff')?.addEventListener('click', async () => { await api('/api/spotify', { method: 'DELETE' }); render(); });
});
route(/^\/settings\/status$/, async () => {
  const cur = S.me.status || {};
  let music = cur.music || null, photo = null;
  shell(topbar(t('status_title')) + `<div class="pad"><p class="muted" style="margin-top:0">${t('status_text')}</p>
    <div class="row" style="gap:8px"><input class="input" id="se" maxlength="8" value="${esc(cur.emoji || '')}" placeholder="😎" style="width:70px;text-align:center;font-size:22px"><input class="input grow" id="st" maxlength="60" value="${esc(cur.text || '')}" placeholder="${t('status_ph')}"></div>
    <div class="field" style="margin-top:12px"><span>${t('add_music')}</span><div class="row"><span class="grow" id="sm">${music ? musicChip(music) : `<span class="muted small">—</span>`}</span><button class="btn sm" id="smb">${t('choose')}</button></div></div>
    <div class="field"><span>${t('photo')}</span><label class="btn sm">${ic('i-camera')} ${t('choose')}<input type="file" accept="image/*" id="sp" hidden></label> <span id="spn" class="small muted"></span></div>
    <div class="err" id="err"></div><button class="btn primary block" id="go">${t('save_btn')}</button>${S.me.status ? `<button class="btn block" id="clr" style="margin-top:8px">${t('status_clear')}</button>` : ''}
    <p class="hint">${t('status_hint')}</p></div>`);
  $('#smb').onclick = () => musicSheet({ sounds: true, video: false, current: music }, (m) => { music = m; $('#sm').innerHTML = m ? musicChip(m) : '—'; });
  $('#sp').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { photo = await shrink(f, 1080); $('#spn').textContent = '✓'; } catch { toast(t('err_bad_image')); } };
  const save = async (clear) => { const fd = new FormData(); if (!clear) { fd.append('text', $('#st').value); fd.append('emoji', $('#se').value); if (music) fd.append('music', JSON.stringify(music)); if (photo) fd.append('file', photo, 'status.jpg'); }
    try { await upload('/api/me/status', fd); await refreshMe(); toast(t('saved_settings')); go('/u/' + S.me.username); } catch (err) { $('#err').textContent = errText(err); } };
  $('#go').onclick = () => save(false); $('#clr')?.addEventListener('click', () => save(true));
});
route(/^\/settings\/highlights$/, async () => {
  shell(topbar(t('highlights_title')) + '<div class="pad" id="hv"><div class="spin"></div></div>');
  const [{ posts }, { highlights }] = await Promise.all([api('/api/me/story-archive'), api(`/api/users/${S.me.id}/highlights`)]);
  const sel = new Set();
  $('#hv').innerHTML = `${highlights.length ? `<h4>${t('your_highlights')}</h4><div class="list" style="margin:0 -16px 12px">${highlights.map((h) => `<div class="li"><span class="hl-c sm">${h.cover ? `<img src="${esc(h.cover)}" alt="">` : ''}</span><div class="t"><b>${esc(h.title)}</b><small>${h.count}</small></div><button class="btn sm danger" data-del="${h.id}">${t('delete')}</button></div>`).join('')}</div>` : ''}
    <h4>${t('new_highlight')}</h4><input class="input" id="ht" maxlength="30" placeholder="${t('highlight_name_ph')}"><p class="hint">${t('pick_stories')}</p>
    ${posts.length ? `<div class="grid3 pick">${posts.map((p) => `<button class="cell" data-pid="${p.id}">${p.thumb || p.media ? `<img src="${esc(p.isVideo ? p.thumb : p.media)}" alt="" loading="lazy">` : ''}<span class="tick">${ic('i-check')}</span></button>`).join('')}</div>` : `<p class="muted">${t('no_stories_yet')}</p>`}
    <button class="btn primary block" id="hgo" style="margin-top:12px">${t('create')}</button>`;
  $('#hv').onclick = async (e) => {
    const c = e.target.closest('[data-pid]'); if (c) { const id = Number(c.dataset.pid); sel.has(id) ? sel.delete(id) : sel.add(id); c.classList.toggle('on', sel.has(id)); }
    const d = e.target.closest('[data-del]'); if (d) { await api('/api/highlights/' + d.dataset.del, { method: 'DELETE' }); render(); }
    if (e.target.closest('#hgo')) { try { await api('/api/highlights', { method: 'POST', body: { title: $('#ht').value, postIds: [...sel] } }); toast(t('done')); go('/u/' + S.me.username); } catch (err) { toast(errText(err)); } }
  };
});
route(/^\/settings\/duos$/, async () => {
  shell(topbar(t('duo_title')) + '<div class="pad" id="dv"><div class="spin"></div></div>');
  const { duos } = await api('/api/me/duos');
  $('#dv').innerHTML = `<p class="muted" style="margin-top:0">${t('duo_text')}</p>
    ${duos.map((d) => `<div class="card"><div class="row" style="gap:10px"><span class="duo-av">${d.members.map((m) => av(m, 34)).join('')}</span><div class="grow"><b>${esc(d.name)}</b><div class="muted small">@${esc(d.handle)} · ${t('duo_' + d.status)}</div></div></div>
      <div class="acts-row">${d.invitedMe ? `<button class="btn sm primary" data-da="accept" data-id="${d.id}">${t('accept')}</button><button class="btn sm" data-da="leave" data-id="${d.id}">${t('decline')}</button>` : d.status === 'active' ? `<a class="btn sm" href="#/d/${esc(d.handle)}">${t('view_profile')}</a><button class="btn sm danger" data-da="leave" data-id="${d.id}">${t('duo_leave')}</button>` : `<button class="btn sm" data-da="leave" data-id="${d.id}">${t('cancel')}</button>`}</div></div>`).join('')}
    <h4>${t('duo_new')}</h4>
    <label class="field"><span>${t('duo_partner')}</span><input class="input" id="dp" placeholder="@vriend" autocapitalize="off"></label>
    <label class="field"><span>${t('duo_name')}</span><input class="input" id="dn" maxlength="50" placeholder="Delius & Anna"></label>
    <label class="field"><span>${t('duo_handle')}</span><input class="input" id="dh" maxlength="30" placeholder="delius.en.anna" autocapitalize="off"></label>
    <div class="err" id="err"></div><button class="btn primary block" id="dgo">${t('duo_invite')}</button><p class="hint">${t('duo_hint')}</p>`;
  $('#dv').onclick = async (e) => {
    const a = e.target.closest('[data-da]'); if (a) { await api(`/api/duos/${a.dataset.id}/${a.dataset.da}`, { method: 'POST' }); render(); }
    if (e.target.closest('#dgo')) { try { await api('/api/duos', { method: 'POST', body: { partner: $('#dp').value, name: $('#dn').value, handle: $('#dh').value } }); toast(t('duo_sent')); render(); } catch (err) { $('#err').textContent = errText(err); } }
  };
});
route(/^\/d\/([a-z0-9._]+)$/, async (handle) => {
  shell(topbar('@' + handle) + '<div id="dpv"><div class="spin"></div></div>', { wide: true });
  let d; try { d = await api('/api/duos/' + handle); } catch { $('#dpv').innerHTML = empty('i-users', t('user_not_found'), ''); return; }
  $('#dpv').innerHTML = `<div class="prof"><div class="prof-top"><span class="duo-av big">${d.duo.members.map((m) => `<a href="#/u/${esc(m.username)}">${av(m, 72)}</a>`).join('')}</span>
      <div class="prof-stats"><button><b>${nf(d.posts.length)}</b><span>${t('posts')}</span></button></div></div>
      <div class="prof-name"><b>${esc(d.duo.name)}</b> <span class="chip">${t('duo_badge')}</span></div>
      <div class="muted small">${d.duo.members.map((m) => `<a href="#/u/${esc(m.username)}">@${esc(m.username)}</a>`).join(' & ')}</div>${d.duo.bio ? `<div class="prof-bio">${richText(d.duo.bio)}</div>` : ''}
      ${d.mine ? `<div class="prof-btns"><a class="btn" href="#/create">${t('create')}</a></div>` : ''}</div>
    ${d.posts.length ? `<div class="grid3">${d.posts.map(gridCell).join('')}</div>` : empty('i-camera', t('no_posts'), d.mine ? t('duo_first_post') : '')}`;
});
route(/^\/settings\/2fa$/, async () => {
  shell(topbar(t('twofa_title')) + '<div class="pad" id="tv"></div>');
  if (S.me.twoFactor) {
    $('#tv').innerHTML = `<div class="eu-note"><p><b>${ic('i-shield')} ${t('twofa_on')}</b></p><p>${t('twofa_on_text')}</p></div>
      <label class="field"><span>${t('password')}</span><input class="input" type="password" id="pw" autocomplete="current-password"></label><label class="field"><span>${t('twofa_code')}</span><input class="input" id="cd" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>
      <div class="err" id="err"></div><button class="btn block danger" id="off">${t('twofa_disable')}</button>`;
    $('#off').onclick = async () => { try { await api('/api/me/2fa/disable', { method: 'POST', body: { password: $('#pw').value, code: $('#cd').value } }); await refreshMe(); render(); } catch (e) { $('#err').textContent = errText(e); } };
    return;
  }
  const r = await api('/api/me/2fa/setup', { method: 'POST' });
  $('#tv').innerHTML = `<p class="muted" style="margin-top:0">${t('twofa_text')}</p>
    <ol class="install-steps"><li>${t('twofa_step1')}</li><li>${t('twofa_step2')}</li><li>${t('twofa_step3')}</li></ol>
    <a class="btn block" href="${esc(r.uri)}">${ic('i-shield')} ${t('twofa_open_app')}</a>
    <div class="field" style="margin-top:12px"><span>${t('twofa_secret')}</span><code class="secret" id="sec">${esc(r.secret.replace(/(.{4})/g, '$1 ').trim())}</code><button class="btn sm" id="cp">${t('copy')}</button></div>
    <label class="field"><span>${t('twofa_code')}</span><input class="input" id="cd" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456"></label>
    <div class="err" id="err"></div><button class="btn primary block" id="on">${t('twofa_enable')}</button>`;
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(r.secret); toast(t('link_copied')); } catch {} };
  $('#on').onclick = async () => { try { await api('/api/me/2fa/enable', { method: 'POST', body: { code: $('#cd').value } }); await refreshMe(); toast(t('twofa_enabled')); render(); } catch (e) { $('#err').textContent = errText(e); } };
});
route(/^\/settings\/sessions$/, async () => {
  shell(topbar(t('sessions_title')) + '<div class="pad" id="sv"><div class="spin"></div></div>');
  const { sessions } = await api('/api/me/sessions');
  $('#sv').innerHTML = `<div class="list" style="margin:0 -16px">${sessions.map((x) => `<div class="li">${ic('i-globe')}<div class="t"><b>${esc(x.device)}</b><small>${new Date(x.createdAt).toLocaleString(S.lang)}${x.current ? ' · ' + t('this_device') : ''}</small></div></div>`).join('')}</div>
    <button class="btn block danger" id="lo" style="margin-top:12px">${t('logout_others')}</button>`;
  $('#lo').onclick = async () => { await api('/api/me/sessions', { method: 'DELETE' }); toast(t('done')); render(); };
});
route(/^\/settings\/interests$/, async () => {
  shell(topbar(t('interests_title')) + '<div class="pad" id="iv"><div class="spin"></div></div>');
  let d; try { d = await api('/api/me/interests'); } catch (e) { $('#iv').innerHTML = errText(e); return; }
  const chips = (arr, f) => arr.length ? `<div class="chips">${arr.map(f).join('')}</div>` : `<p class="muted small">${t('nothing_yet')}</p>`;
  const picked = new Set(d.picked || []);
  $('#iv').innerHTML = `<h4 style="margin-top:0">${t('pick_title')}</h4><p class="muted small" style="margin-top:0">${t('pick_text')}</p>
    <div class="cat-grid" id="cats">${(d.categories || []).map((k) => `<button class="cat ${picked.has(k) ? 'on' : ''}" data-cat="${k}">${CAT_EMOJI[k] || '•'} ${t('cat_' + k)}</button>`).join('')}</div>
    <h4>${t('followed_tags')}</h4><div id="ftags"><span class="muted small">…</span></div>
    <p class="muted" style="margin-top:18px">${t('interests_text')}</p>
    <h4>${t('interests_tags')}</h4>${chips(d.tags, (x) => `<span class="chip">#${esc(x.tag)}</span>`)}
    <h4>${t('interests_countries')}</h4>${chips(d.countries, (x) => `<span class="chip">${flag(x.code, 16)} ${esc(countryName(x.code))}</span>`)}
    <h4>${t('interests_people')}</h4>${d.people.length ? `<div class="list">${d.people.map((u) => `<a class="li" href="#/u/${esc(u.username)}">${av(u, 34)}<div class="t">${nameTag(u)}</div></a>`).join('')}</div>` : `<p class="muted small">${t('nothing_yet')}</p>`}
    <div class="eu-note"><p>${t(d.personalisedAds ? 'interests_ads_on' : 'interests_ads_off')}</p><button class="btn sm" id="ck">${t('cookie_settings')}</button></div>
    <button class="btn block danger" id="reset">${t('interests_reset')}</button>
    <p class="hint">${t('interests_reset_hint')}</p>`;
  api('/api/me/tags').then(({ tags }) => { $('#ftags').innerHTML = tags.length ? `<div class="chips">${tags.map((tg) => `<a class="chip" href="#/tag/${encodeURIComponent(tg)}">#${esc(tg)}</a>`).join('')}</div>` : `<p class="muted small">${t('followed_tags_none')}</p>`; }).catch(() => {});
  $('#cats').onclick = async (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; const k = b.dataset.cat; picked.has(k) ? picked.delete(k) : picked.add(k); b.classList.toggle('on');
    try { await api('/api/me/interests/picked', { method: 'PUT', body: { picked: [...picked] } }); } catch (err) { toast(errText(err)); } };
  $('#ck').onclick = () => cookieSheet();
  $('#reset').onclick = async () => { if (await confirmSheet(t('interests_reset'), t('interests_reset_q'), t('interests_reset'))) { await api('/api/me/interests', { method: 'DELETE' }); toast(t('done')); render(); } };
});
route(/^\/settings\/data$/, async () => {
  try { S.config = await api('/api/config'); } catch {}
  shell(topbar(t('hosting_title')) + `<div class="pad">${hostingNote(true)}</div>`);
});
route(/^\/settings\/password$/, async () => {
  shell(topbar(t('change_password')) + `<div class="pad"><label class="field"><span>${t('current_password')}</span><input class="input" type="password" id="cp" autocomplete="current-password"></label>
    <label class="field"><span>${t('new_password')}</span><input class="input" type="password" id="np" autocomplete="new-password" minlength="8"></label><div class="err" id="err"></div><button class="btn primary block" id="go">${t('save_btn')}</button></div>`);
  $('#go').onclick = async () => { try { await api('/api/me/password', { method: 'POST', body: { current: $('#cp').value, password: $('#np').value } }); toast(t('saved_settings')); go('/settings'); } catch (e) { $('#err').textContent = errText(e); } };
});
route(/^\/settings\/delete$/, async () => {
  shell(topbar(t('delete_account')) + `<div class="pad"><div class="banner">${t('delete_account_text')}</div>
    <a class="btn block" href="/api/me/export" download="kring-data.json">${t('download_data')}</a><div style="height:16px"></div>
    <label class="field"><span>${t('confirm_password')}</span><input class="input" type="password" id="pw" autocomplete="current-password"></label><div class="err" id="err"></div>
    <button class="btn danger block" id="go">${t('delete_forever')}</button></div>`);
  $('#go').onclick = async () => {
    if (!(await confirmSheet(t('delete_account'), t('delete_account_q'), t('delete_forever')))) return;
    try { await api('/api/me', { method: 'DELETE', body: { password: $('#pw').value } }); S.me = null; go('/'); render(); } catch (e) { $('#err').textContent = errText(e); }
  };
});
route(/^\/settings\/invite$/, async () => {
  shell(topbar(t('inv_title')) + '<div id="iv" class="pad"><div class="spin"></div></div>');
  const d = await api('/api/me/invites');
  $('#iv').innerHTML = `<div class="card" style="background:var(--grad);color:#fff;border:0;text-align:center"><h3 style="margin:4px 0 6px">${t('inv_title')}</h3><p style="margin:0 0 12px">${t('inv_text')}</p>
      <div class="vcode" style="font-size:15px;letter-spacing:0;background:#ffffff22;border-color:#ffffff66;color:#fff">${esc(d.link)}</div>
      <div class="row" style="gap:8px;justify-content:center"><button class="btn" id="ivshare">${ic('i-send')} ${t('share')}</button><button class="btn" id="ivcopy">${t('copy')}</button></div></div>
    <div class="sect">${t('inv_joined', { n: d.count })}</div>
    ${d.users.length ? `<div class="list">${d.users.map((u) => `<a class="menu-li" href="#/u/${esc(u.username)}">${av(u, 36)}<span class="grow">${nameTag(u)}</span></a>`).join('')}</div>` : `<p class="small muted center">${t('inv_none')}</p>`}`;
  $('#ivcopy').onclick = () => navigator.clipboard?.writeText(d.link).then(() => toast(t('copied')));
  $('#ivshare').onclick = async () => { if (navigator.share) { try { await navigator.share({ title: 'Kring', text: t('inv_share_text'), url: d.link }); } catch {} } else navigator.clipboard?.writeText(d.link).then(() => toast(t('copied'))); };
});
route(/^\/settings\/verify$/, async () => {
  shell(topbar(t('request_verification')) + '<div id="vv" class="pad"><div class="spin"></div></div>');
  if (S.me.verified) { $('#vv').innerHTML = empty('i-check', t('you_are_verified'), ''); return; }
  const { request, code } = await api('/api/verify');
  if (request && request.status === 'open') {
    $('#vv').innerHTML = empty('i-check', t('verify_pending'), t('verify_pending_text')) + `<div class="center"><button class="btn sm" id="vwd">${t('verify_withdraw')}</button></div>`;
    $('#vwd').onclick = async () => { if (!(await confirmSheet(t('verify_withdraw'), t('verify_withdraw_q'), t('verify_withdraw')))) return; try { await api('/api/verify', { method: 'DELETE' }); toast(t('done')); render(); } catch (err) { toast(errText(err)); } };
    return;
  }
  $('#vv').innerHTML = `<div class="row" style="gap:12px;margin-bottom:12px"><svg style="width:44px;height:44px"><use href="#i-badge"/></svg><div><b style="font-size:18px">${t('verify_title')}</b><div class="muted small">${t('verify_intro')}</div></div></div>
    ${request && request.status === 'rejected' ? `<div class="banner">${t('verify_rejected_banner')}</div>` : ''}
    <label class="field"><span>${t('verify_category')}</span><select class="input" id="vc">${['creator', 'artist', 'athlete', 'public_figure', 'journalist', 'brand', 'organisation', 'other'].map((c) => `<option value="${c}">${esc(t('cat_' + c))}</option>`).join('')}</select></label>
    <label class="field"><span>${t('verify_reason')}</span><textarea class="input" id="vr" maxlength="800" placeholder="${t('verify_reason_ph')}"></textarea></label>
    <label class="field"><span>${t('verify_links')}</span><textarea class="input" id="vl" maxlength="800" placeholder="https://youtube.com/@…&#10;https://tiktok.com/@…"></textarea></label>
    <p class="hint">${t('verify_links_hint')}</p>
    <div class="seg" id="vmeth" style="margin:6px 0 12px"><button data-m="video" class="on">${t('vm_video')}</button><button data-m="links">${t('vm_links')}</button></div>
    <div class="proof" id="vlinks" hidden><div class="proof-h">${ic('i-at')}<b>${t('vm_links_title')}</b></div>
      <p class="small">${t('vm_links_text')}</p><div class="vcode" id="vcode">${esc(code || '')}</div>
      <button class="btn sm block" id="vcopy" type="button">${t('copy')}</button><p class="small muted">${t('vm_links_after')}</p></div>
    <div id="vvideo"><div class="proof"><div class="proof-h">${ic('i-camera')}<b>${t('verify_video')}</b></div>
      <ol class="small">${['vv1', 'vv2', 'vv3', 'vv4'].map((k) => `<li>${t(k)}</li>`).join('')}</ol>
      <label class="btn block" id="vvl">${ic('i-camera')} <span id="vvt">${t('verify_video_btn')}</span><input type="file" accept="video/*" capture="user" id="vvf" hidden></label>
      <label class="btn block" style="margin-top:8px">${ic('i-image')} ${t('verify_video_gallery')}<input type="file" accept="video/*,video/mp4,video/quicktime" id="vvg" hidden></label></div>
    <div class="proof"><div class="proof-h">${ic('i-badge')}<b>${t('verify_doc')}</b></div>
      <p class="small muted">${t('verify_doc_text')}</p>
      <label class="btn block" id="vdl">${ic('i-camera')} <span id="vdt">${t('verify_doc_btn')}</span><input type="file" accept="image/*,.heic,.heif" id="vdf" hidden></label></div>
    <p class="hint">${t('verify_privacy')}</p>
    <label class="row" style="align-items:flex-start;gap:10px;margin:10px 0"><input type="checkbox" id="vcons" style="width:20px;height:20px;margin-top:2px;accent-color:var(--brand)"><span class="small">${t('verify_consent')}</span></label></div>
    <div class="bar" id="vbar" hidden><i></i></div><div class="err" id="err"></div><button class="btn primary block" id="go">${t('send_request')}</button>`;
  let vid = null, docBlob = null, vframes = [], method = 'video';
  $('#vmeth').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; method = b.dataset.m; $$('#vmeth [data-m]').forEach((x) => x.classList.toggle('on', x === b)); $('#vlinks').hidden = method !== 'links'; $('#vvideo').hidden = method === 'links'; };
  $('#vcopy').onclick = () => { navigator.clipboard?.writeText(code).then(() => toast(t('copied'))).catch(() => {}); };
  $('#vvg').onchange = (e) => $('#vvf').onchange(e);
  $('#vvf').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 40 * 1024 * 1024) { toast(t('err_verify_video_big')); return; }
    try { const m = await videoMeta(f); if (m.duration > 61) { toast(t('err_verify_video_long')); return; } vframes = await videoFrames(f, 5); } catch { toast(t('err_bad_video')); return; }
    vid = f; $('#vvt').textContent = '✓ ' + t('verify_video_ok'); $('#vvl').classList.add('ok');
  };
  $('#vdf').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const masked = await coverEditor(await shrink(f, 1800)); if (!masked) return; docBlob = masked; $('#vdt').textContent = '✓ ' + t('verify_doc_ok'); $('#vdl').classList.add('ok'); } catch { toast(t('err_bad_image')); } };
  $('#go').onclick = async () => {
    if (method === 'links') {
      if (!/https:\/\//.test($('#vl').value)) return ($('#err').textContent = t('err_verify_links_needed'));
      const fd = new FormData(); fd.append('method', 'links'); fd.append('category', $('#vc').value); fd.append('reason', $('#vr').value); fd.append('links', $('#vl').value);
      $('#go').disabled = true;
      try { const r = await api('/api/verify', { method: 'POST', form: fd }); toast(t(r.codeFound ? 'vm_sent_found' : 'vm_sent')); go('/settings'); } catch (e) { $('#err').textContent = errText(e); $('#go').disabled = false; }
      return;
    }
    if (!vid) return ($('#err').textContent = t('err_verify_video_needed'));
    if (!docBlob) return ($('#err').textContent = t('err_verify_doc_needed'));
    const fd = new FormData(); fd.append('category', $('#vc').value); fd.append('reason', $('#vr').value); fd.append('links', $('#vl').value);
    if (!$('#vcons').checked) return ($('#err').textContent = t('err_verify_consent_needed'));
    fd.append('video', vid, vid.name || 'verify.mp4'); fd.append('doc', docBlob, 'name.jpg'); fd.append('consentAi', '1');
    for (const fr of vframes) fd.append('frames', fr, 'frame.jpg');
    try { fd.append('docframe', await shrink(docBlob, 1024), 'doc-small.jpg'); } catch {}
    try { fd.append('docblur', await pixelate(docBlob), 'doc-blur.jpg'); } catch {}
    $('#go').disabled = true; $('#vbar').hidden = false;
    try { const r = await upload('/api/verify', fd, (p) => { $('#vbar i').style.width = Math.round(p * 100) + '%'; }); toast(t(r.result === 'approved' ? 'verify_ai_approved' : r.result === 'rejected' ? 'verify_ai_rejected' : 'verify_sent')); await refreshMe(); render(); }
    catch (e) { $('#err').textContent = errText(e); $('#go').disabled = false; $('#vbar').hidden = true; }
  };
});
route(/^\/settings\/plus$/, async () => {
  shell(topbar('Kring+') + `<div class="pad"><div class="pp-head" style="text-align:center;padding:30px 20px"><svg style="width:64px;height:64px"><use href="#logo"/></svg><b style="display:block;font-size:40px;margin-top:8px">Kring+</b><p style="margin:6px 0 0;opacity:.95">${t('plus_tagline')}</p></div>
    <div class="list" style="margin:16px -16px">${['plus_f1', 'plus_f2', 'plus_f3', 'plus_f4'].map((k) => `<div class="li">${ic('i-check')}<div class="t">${t(k)}</div></div>`).join('')}</div>
    ${S.me.plus ? `<div class="banner" style="background:color-mix(in srgb,var(--ok) 15%,transparent)">${t('plus_active_until', { date: dateStr(S.me.plusUntil) })}</div>` : `<button class="btn primary block" disabled>${t('plus_soon')}</button><p class="hint center" style="margin-top:10px">${t('plus_soon_text')}</p>`}</div>`);
});

// ---------------------------------------------------------------- AI HELPER
route(/^\/help$/, async () => {
  shell(topbar(t('help')) + `<div class="chat"><div class="msgs" id="hm"></div><form class="composer" id="hf"><input class="input" id="hq" maxlength="800" placeholder="${t('help_placeholder')}" autocomplete="off" aria-label="${t('help_placeholder')}"><button>${t('send')}</button></form></div>`);
  const hist = [];
  const add = (role, text) => {
    hist.push({ role, text });
    $('#hm').insertAdjacentHTML('beforeend', role === 'user' ? `<div class="msg me">${esc(text)}</div>` : `<div class="bot-msg"><span class="av" style="width:30px;height:30px;color:#fff">${ic('i-bot')}</span><div class="msg">${esc(text)}</div></div>`);
    $('#hm').scrollTop = $('#hm').scrollHeight;
  };
  add('bot', t('helper_hello'));
  $('#hm').insertAdjacentHTML('beforeend', `<div class="row wrap" style="gap:6px">${['faq1', 'faq2', 'faq3', 'faq4'].map((k) => `<button class="chip" data-faq="${k}">${t(k)}</button>`).join('')}</div>`);
  const ask = async (q) => {
    add('user', q);
    $('#hm').insertAdjacentHTML('beforeend', '<div class="bot-msg" id="typing"><span class="av" style="width:30px;height:30px"></span><div class="msg muted">…</div></div>');
    try { const r = await api('/api/helper', { method: 'POST', body: { question: q, history: hist.slice(-6) } }); $('#typing')?.remove(); add('bot', r.answer || t('helper_offline')); }
    catch (e) { $('#typing')?.remove(); add('bot', errText(e)); }
  };
  $('#hm').onclick = (e) => { const f = e.target.closest('[data-faq]'); if (f) ask(t(f.dataset.faq)); };
  $('#hf').onsubmit = (e) => { e.preventDefault(); const v = $('#hq').value.trim(); if (v) { $('#hq').value = ''; ask(v); } };
});

// ---------------------------------------------------------------- LEGAL
function legalView(which, standalone) {
  const key = { rules: 'community_rules', privacy: 'privacy_policy', terms: 'terms' }[which] || 'community_rules';
  const html = (window.KRING_LEGAL[S.lang] || window.KRING_LEGAL.en)[which] || window.KRING_LEGAL.en[which];
  const bz = S.config?.business;
  const imprint = which === 'rules' ? '' : `<h3>${t('imprint_title')}</h3><p>${bz ? `${esc(bz.name)}<br>${t('biz_kvk')}: ${esc(bz.kvk)}${bz.btw ? `<br>${t('biz_btw')}: ${esc(bz.btw)}` : ''}${bz.address ? `<br>${esc(bz.address)}` : ''}<br>${esc(bz.email || '')}` : t('imprint_hobby')}</p>`;
  const body = `${topbar(t(key))}<div class="prose">${html.replace(/\{contact\}/g, esc(S.config?.contactEmail || t('contact_in_settings')))}${imprint}</div>`;
  if (standalone) { $('#app').innerHTML = `<div class="main">${body}</div>`; return; }
  shell(body);
}
route(/^\/legal\/(rules|privacy|terms)$/, (w) => legalView(w));

// ---------------------------------------------------------------- KRING HQ (moderation)
route(/^\/hq$/, async () => {
  const tab = S.query.get('tab') || 'overview';
  const owner = S.me.role === 'owner';
  const tabs = ['overview', 'reports', 'appeals', 'verify', 'users', 'sounds', 'log', ...(owner ? ['stats', 'algo', 'ads', 'backups'] : [])];
  shell(topbar('Kring HQ', { back: false, right: `<span class="chip brand">${owner ? t('role_owner') : t('role_mod')}</span>` }) +
    `<div class="hq-tabs">${tabs.map((k) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${t('hq_' + k)}<span class="n" data-hqn="${k}" hidden></span></button>`).join('')}</div><div id="hq"><div class="spin"></div></div>`, { wide: true });
  $$('[data-t]').forEach((b) => (b.onclick = () => go('/hq?tab=' + b.dataset.t)));
  const box = $('#hq');
  const views = { overview: hqOverview, reports: hqReports, appeals: hqAppeals, verify: hqVerify, users: hqUsers, sounds: hqSounds, stats: hqStats, log: hqLog, ads: hqAds, backups: hqBackups, algo: hqAlgo };
  if (S.me.role === 'mod' && !S.me.twoFactor) { box.innerHTML = `<div class="pad">${empty('i-shield', t('mod_2fa_title'), t('mod_2fa_text'))}<a class="btn primary block" href="#/settings/2fa">${t('n_staff_2fa_btn')}</a></div>`; return; }
  try { await views[tab](box); } catch (e) { box.innerHTML = `<p class="pad">${errText(e)}</p>`; }
}, { mod: true });

// Per-user data overview, owner only, behind the data vault password.
route(/^\/hq\/user\/(\d+)$/, async (id) => {
  shell(topbar(t('user_data')) + '<div class="pad" id="dv"><div class="spin"></div></div>', { wide: true });
  const box = $('#dv');
  if (S.me.role !== 'owner') { box.innerHTML = `<p class="muted">${t('owner_only')}</p>`; return; }
  const vs = await api('/api/admin/vault');
  if (!vs.unlocked) {
    box.innerHTML = `<div class="vault">${ic('i-lock')}<h2>${t(vs.set ? 'vault_locked' : 'vault_setup')}</h2><p class="muted">${t(vs.set ? 'vault_locked_text' : 'vault_setup_text')}</p>
      <input class="input" type="password" id="vp" autocomplete="${vs.set ? 'current-password' : 'new-password'}" placeholder="${t('vault_password')}">
      ${vs.set ? '' : `<input class="input" type="password" id="vp2" autocomplete="new-password" placeholder="${t('confirm_password')}" style="margin-top:8px"><p class="hint">${t('vault_rules')}</p>`}
      <div class="err" id="err"></div><button class="btn primary block" id="vgo">${t(vs.set ? 'vault_open' : 'vault_create')}</button></div>`;
    $('#vgo').onclick = async () => {
      try {
        if (!vs.set && $('#vp').value !== $('#vp2').value) throw { code: 'passwords_differ' };
        await api(vs.set ? '/api/admin/vault/unlock' : '/api/admin/vault/setup', { method: 'POST', body: { password: $('#vp').value } }); render();
      } catch (e) { $('#err').textContent = errText(e); }
    };
    $('#vp').onkeydown = (e) => { if (e.key === 'Enter') $('#vgo').click(); };
    return;
  }
  let d; try { d = await api(`/api/admin/users/${id}/dossier`); } catch (e) { box.innerHTML = errText(e); return; }
  const a = d.account, row = (k, v) => v === null || v === undefined || v === '' ? '' : `<div class="dv-row"><span>${esc(t(k))}</span><b>${v === true ? '✓' : v === false ? '–' : esc(String(v))}</b></div>`;
  const when = (ms) => (ms ? new Date(ms).toLocaleString(S.lang) : '–');
  const card = (title, icon, inner) => `<div class="card dv-card"><h4>${ic(icon)} ${t(title)}</h4>${inner}</div>`;
  box.innerHTML = `<div class="row" style="gap:14px;margin-bottom:14px">${av({ ...a, displayName: a.displayName }, 64)}<div class="grow"><h2 style="margin:0">${esc(a.displayName)}</h2><a href="#/u/${esc(a.username)}" class="muted">@${esc(a.username)}</a></div>
      <button class="btn sm" id="vlock">${ic('i-lock')} ${t('vault_lock')}</button></div>
    <div class="dv-grid">
    ${card('dv_account', 'i-users', row('email', a.email) + row('recovery_email', a.recoveryEmail) + row('phone', a.phone) + row('birthday', a.birthdate) + row('dv_age', a.age) + row('country', a.country ? countryName(a.country) : '') + row('language', LANG_NAMES[a.language] || a.language) + row('dv_role', a.role) + row('dv_verified', a.verified) + row('private_account', a.private) + row('dv_ai', a.aiAccount) + row('dv_created', when(a.createdAt)) + row('dv_last_seen', when(a.lastSeen)) + row('Mastodon', a.mastodon) + row('Discord', a.discord) + row('Spotify', a.spotify) + row('dv_label', a.label ? t('label_' + a.label) : '') + row('dv_botscore', a.botScore === null ? '' : Math.round(a.botScore * 100) + '%') + (a.banned ? row('dv_banned', when(a.banned.until) + ' – ' + a.banned.reason) : ''))}
      ${card('dv_security', 'i-shield', row('dv_signup_ip', a.signupIp) + row('dv_last_ip', a.lastIp ? a.lastIp + ' (' + when(a.lastIpAt) + ')' : '') + row('dv_same_ip', (a.sameIpAccounts || []).map((x) => '@' + x).join(', ')) + (a.sessions || []).map((x) => row(when(x.at), [x.device, x.ip, x.country ? countryName(x.country) : ''].filter(Boolean).join(' · '))).join('') + `<p class="hint">${t('dv_ip_note')}</p>`)}
    ${card('dv_consent', 'i-shield', row('dv_c_stats', d.consent.statistics) + row('dv_c_ads', d.consent.personalisedAds) + row('dv_c_chrono', d.consent.chronologicalFeed) + row('dv_c_reset', d.consent.interestsResetAt ? when(d.consent.interestsResetAt) : ''))}
    ${card('dv_activity', 'i-heart', `<div class="kpis tight">${Object.entries(d.activity).map(([k, v]) => `<div class="kpi"><b>${nf(v)}</b><span>${t('dv_' + k)}</span></div>`).join('')}</div>`)}
    ${card('dv_interests', 'i-bot', `<div class="chips">${d.interests.topics.map((x) => `<span class="chip">#${esc(x.tag)}</span>`).join('') || `<span class="muted small">${t('nothing_yet')}</span>`}</div><div class="chips">${d.interests.countries.map((x) => `<span class="chip">${flag(x.code, 16)} ${esc(countryName(x.code))}</span>`).join('')}</div>
      <div class="chips">${d.interests.closestPeople.map((u) => `<a class="chip" href="#/u/${esc(u.username)}">${av(u, 18)} ${esc(u.username)}</a>`).join('')}</div>`)}
    ${card('dv_safety', 'i-hq', row('dv_strikes', d.safety.strikes30d) + row('dv_reports_made', d.safety.reportsMade) + row('dv_blocked_by', d.safety.blockedBy)
      + (d.safety.warnings.length ? `<div class="sect">${t('dv_warnings')}</div>` + d.safety.warnings.map((w) => `<div class="small">${esc(w.reason)} <span class="muted">· ${when(w.created_at)}</span></div>`).join('') : '')
      + (d.safety.reportsAgainst.length ? `<div class="sect">${t('dv_reports_against')}</div>` + d.safety.reportsAgainst.map((r) => `<div class="small">${esc(r.target_type)} · ${esc(r.reason)} · ${esc(r.status)}${r.decision ? ' → ' + esc(r.decision) : ''} <span class="muted">· ${when(r.created_at)}</span></div>`).join('') : '')
      + (d.safety.modLog.length ? `<div class="sect">${t('dv_modlog')}</div>` + d.safety.modLog.map((l) => `<div class="small">${esc(l.actor_name)}: ${esc(l.action)} <span class="muted">· ${when(l.created_at)}</span></div>`).join('') : ''))}
    ${card('dv_ai_summary', 'i-bot', `<div id="aisum" class="small muted">${t('dv_ai_hint')}</div><button class="btn sm" id="aigo" style="margin-top:8px">${ic('i-bot')} ${t('dv_ai_go')}</button>`)}
    </div>
    <div id="algorep"></div>
    ${card('dv_recent_posts', 'i-grid', d.recentPosts.length ? `<div class="grid3">${d.recentPosts.map((p) => `<a href="#/p/${p.id}" class="cell">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : ''}</a>`).join('')}</div>` : `<p class="muted small">${t('nothing_yet')}</p>`)}
    ${card('dv_recent_comments', 'i-chat', d.recentComments.map((c) => `<div class="small" style="margin:4px 0">${esc(c.text)} <span class="muted">· ${when(c.created_at)}${c.status !== 'visible' ? ' · ' + esc(c.status) : ''}</span></div>`).join('') || `<p class="muted small">${t('nothing_yet')}</p>`)}
    <p class="hint">${t('dv_note')}</p>`;
  $('#vlock').onclick = async () => { await api('/api/admin/vault/lock', { method: 'POST' }); render(); };
  algoReport($('#algorep'), id);
  $('#aigo').onclick = async () => { $('#aisum').textContent = t('processing'); try { const r = await api(`/api/admin/users/${id}/dossier/ai`, { method: 'POST' }); $('#aisum').innerHTML = r.summary ? esc(r.summary).replace(/\n/g, '<br>') : t('ai_offline'); } catch (e) { $('#aisum').textContent = errText(e); } };
}, { mod: true });
// Algorithm report: a clear overview of what For you learned about this person (rebuilt every 24 hours).
async function algoReport(box, id, refresh = false) {
  if (!box) return;
  box.innerHTML = `<div class="card dv-card ar"><div class="spin"></div></div>`;
  let r; try { r = await api(`/api/admin/users/${id}/algo-report${refresh ? '?refresh=1' : ''}`); } catch (e) { box.innerHTML = `<div class="card dv-card">${errText(e)}</div>`; return; }
  const catName = (c) => `${CAT_EMOJI[c] || '•'} ${esc(t('cat_' + c))}`;
  const bar = (label, score, extra = '') => `<div class="ar-bar"><span class="ar-l">${label}</span><span class="ar-track"><i style="width:${Math.max(3, score)}%"></i></span><b>${score}</b>${extra}</div>`;
  const change = (x) => x.isNew ? `<em class="ar-new">${t('ar_new')}</em>` : x.change > 4 ? `<em class="ar-up">▲${x.change}</em>` : x.change < -4 ? `<em class="ar-down">▼${-x.change}</em>` : '<em></em>';
  const top3 = (r.topics.length ? r.topics.map((x) => esc(x.name)) : r.categories.filter((x) => x.score > 0).map((x) => esc(t('cat_' + x.name)).toLowerCase())).slice(0, 3).map((x) => `<b>${x}</b>`);
  const summary = top3.length ? t('ar_summary', { list: top3.length > 1 ? top3.slice(0, -1).join(', ') + ' ' + t('and') + ' ' + top3.slice(-1) : top3[0] }) : t('ar_summary_none');
  const maxH = Math.max(1, ...r.hours), s = r.signals;
  const lvl = r.strength >= 70 ? 'ar_lvl_high' : r.strength >= 35 ? 'ar_lvl_mid' : 'ar_lvl_low';
  box.innerHTML = `<div class="card dv-card ar">
    <div class="ar-head"><div class="grow"><h4 style="margin:0">${ic('i-bot')} ${t('ar_title')}</h4><span class="muted small">${t('ar_updated', { d: new Date(r.generatedAt).toLocaleString(S.lang) })} · ${t('ar_next', { d: new Date(r.nextAt).toLocaleString(S.lang, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) })} · ${t('ar_group', { g: r.group })}</span></div>
      <button class="btn sm" id="arref">${ic('i-repeat')} ${t('ar_refresh')}</button></div>
    <div class="ar-hero"><div class="ar-ring" style="--p:${r.strength}"><b>${r.strength}</b><small>/100</small></div><div class="grow"><p class="ar-sum">${summary}</p><span class="muted small">${t('ar_strength')}: ${t(lvl)}</span></div></div>
    <div class="ar-grid">
      <section><h5>${t('ar_topics')}</h5>${r.topics.length ? r.topics.map((x) => bar(esc(x.name), x.score, change(x))).join('') : `<p class="muted small">${t('ar_topics_none')}</p>`}
        ${r.avoid.length ? `<h6>${t('ar_avoid')}</h6><div class="chips">${r.avoid.map((x) => `<span class="chip ar-neg">${esc(x)}</span>`).join('')}</div>` : ''}</section>
      <section><h5>${t('ar_cats')}</h5>${r.categories.length ? r.categories.map((x) => bar(catName(x.name), x.score, x.picked ? `<em class="ar-pick" title="${t('ar_picked')}">✓</em>` : '<em></em>')).join('') : `<p class="muted small">${t('nothing_yet')}</p>`}
        ${r.followedTags.length ? `<h6>${t('ar_followed_tags')}</h6><div class="chips">${r.followedTags.map((x) => `<span class="chip">#${esc(x)}</span>`).join('')}</div>` : ''}</section>
      <section><h5>${t('ar_people')}</h5>${r.people.length ? r.people.map((u) => `<a class="ar-person" href="#/u/${esc(u.username)}">${av(u, 30)}<span class="grow">${esc(u.username)}</span><span class="ar-track sm"><i style="width:${u.score}%"></i></span></a>`).join('') : `<p class="muted small">${t('nothing_yet')}</p>`}
        ${r.countries.length ? `<h6>${t('ar_countries')}</h6><div class="chips">${r.countries.map((c) => `<span class="chip">${flag(c.code, 16)} ${esc(countryName(c.code))}</span>`).join('')}</div>` : ''}
        ${r.hashtags.length ? `<h6>${t('ar_hashtags')}</h6><div class="chips">${r.hashtags.map((x) => `<span class="chip">#${esc(x.name)}</span>`).join('')}</div>` : ''}</section>
    </div>
    <h5>${t('ar_signals')}</h5>
    <div class="kpis tight">${[['views', s.views], ['completed', s.completed], ['rewatches', s.rewatches], ['likes', s.likes], ['saves', s.saves], ['comments', s.comments], ['shares', s.shares], ['profileVisits', s.profileVisits], ['skips', s.skips], ['watchMinutes', s.watchMinutes]].map(([k, v]) => `<div class="kpi"><b>${nf(v)}</b><span>${t('ar_s_' + k)}</span></div>`).join('')}</div>
    <div class="ar-rates">${[['ar_completion', r.completionRate], ['ar_skiprate', r.skipRate], ['ar_video', r.videoShare]].map(([k, v]) => `<div><span class="muted small">${t(k)}</span>${bar('', v)}</div>`).join('')}</div>
    <h5>${t('ar_hours')}</h5>
    <div class="ar-hours">${r.hours.map((n, h) => `<div title="${h}:00 · ${n}"><i style="height:${Math.round((n / maxH) * 100)}%"></i><small>${h % 6 === 0 ? h : ''}</small></div>`).join('')}</div>
    <div class="chips" style="margin-top:10px">${r.settings.chronological ? `<span class="chip">${t('ar_set_chrono')}</span>` : ''}${r.settings.hideAi ? `<span class="chip">${t('ar_set_hideai')}</span>` : ''}${r.settings.lessPolitics ? `<span class="chip">${t('ar_set_lesspol')}</span>` : ''}${r.settings.resetAt ? `<span class="chip">${t('ar_set_reset', { d: new Date(r.settings.resetAt).toLocaleDateString(S.lang) })}</span>` : ''}</div>
    <p class="hint">${t('ar_note')}</p></div>`;
  $('#arref').onclick = () => algoReport(box, id, true);
}
async function hqOverview(box) {
  const d = await api('/api/admin/overview');
  const s = d.stats;
  for (const [k, n] of [['reports', s.reports], ['appeals', s.appeals], ['verify', s.verify]]) { const el = $(`[data-hqn=${k}]`); if (el && n) { el.hidden = false; el.textContent = n; } }
  const g = d.ai.guardian, l = d.ai.llm;
  const dot = (on, half) => `<span class="st-dot ${on ? 'on' : half ? 'half' : ''}"></span>`;
  const llmTxt = l.online ? (l.modelReady ? t('ai_online', { m: l.model }) : t('ai_no_model', { m: l.model })) : l.configured ? t('ai_offline') : t('ai_off');
  const agents = [
    ['i-shield', 'Guardian', t('agent_guardian'), g.online, g.online ? t('ai_online_local') : t('ai_wordlist')],
    ['i-hq', 'Judge', t('agent_judge'), l.online && l.modelReady, llmTxt],
    ['i-lock', 'Shield', t('agent_shield'), true, t('ai_rules')],
    ['i-check', 'Verify', t('agent_verify'), l.online && l.modelReady, llmTxt],
    ['i-bot', 'Helper', t('agent_helper'), l.online && l.modelReady, llmTxt],
    ['i-star', 'Analyst', t('agent_analyst'), true, l.online && l.modelReady ? llmTxt : t('ai_rules')],
    ['i-users', 'Bot Hunter', t('agent_bothunter'), true, l.online && l.modelReady ? llmTxt : t('ai_rules')],
    ['i-reels', 'Curator', t('agent_curator'), l.online && l.modelReady, llmTxt],
    ['i-star', 'Editor', t('agent_editor'), true, l.online && l.modelReady ? llmTxt : t('ai_rules')],
  ];
  box.innerHTML = `
    ${s.appeals || s.reports || s.verify ? `<div class="banner">${ic('i-hq')}<span>${t('hq_attention', { r: s.reports, a: s.appeals, v: s.verify })}</span></div>` : ''}
    <div class="kpis">${[['users', s.users], ['new_24h', s.newUsers], ['active_24h', s.active], ['posts', s.posts], ['open_reports', s.reports], ['open_appeals', s.appeals], ['banned', s.banned], ['ai_actions', s.aiActions], ...(d.role === 'owner' ? [['ad_views', s.adImpressions], ['ad_clicks', s.adClicks]] : [])].map(([k, v]) => `<div class="kpi"><b>${nf(v)}</b><span>${t('kpi_' + k)}</span></div>`).join('')}</div>
    <div class="sect">${t('ai_team')}</div>
    <div class="team">${agents.map(([i, n, desc, on, st]) => `<div class="agent"><span class="ic">${ic(i)}</span><div><b>AI ${n}</b><small>${esc(desc)}</small><small style="margin-top:4px">${dot(on, !on)}${esc(st)}</small></div></div>`).join('')}</div>
    ${d.role === 'owner' ? `<div class="row wrap" style="gap:8px;margin:0 16px 12px"><button class="btn sm" id="hb">${ic('i-users')} ${t('hunt_now')}</button><button class="btn sm" id="cu">${ic('i-reels')} ${t('curate_now')}</button><button class="btn sm" id="edn">${ic('i-star')} ${t('editor_now')}</button><button class="btn sm primary" id="offi">${ic('i-check')} ${t('use_official')}</button></div>` : ''}
    <div class="card"><div class="row"><h4 class="grow">${t('daily_report')}${d.report ? ` · ${esc(d.report.day)}` : ''}</h4>${d.role === 'owner' ? `<button class="btn sm" id="rn">${t('refresh')}</button>` : ''}</div>
      <div class="daily">${d.report ? esc(d.report.summary) : t('no_report')}</div></div>`;
  $('#rn')?.addEventListener('click', async (e) => { e.target.disabled = true; e.target.textContent = '…'; await api('/api/admin/report-now', { method: 'POST' }); render(); });
  $('#hb')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api('/api/admin/hunt-bots', { method: 'POST' }); toast(t('hunt_done', r)); } catch (err) { toast(errText(err)); } b.disabled = false; });
  $('#offi')?.addEventListener('click', async () => { try { await api('/api/admin/official/use', { method: 'POST' }); await refreshMe(); toast(t('acc_switched', { u: 'kring' })); go('/u/kring'); render(); } catch (err) { toast(errText(err)); } });
  $('#edn')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; try { const r = await api('/api/admin/editor/run', { method: 'POST' }); toast(t('editor_done', { n: r.featured || 0 })); } catch (err) { toast(errText(err)); } b.disabled = false; });
  $('#cu')?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = '…'; try { const r = await api('/api/admin/curate', { method: 'POST', body: { count: 5 } }); toast(r.ok ? t('curate_done_n', { n: r.posted }) : t('curate_none')); } catch (err) { toast(errText(err)); } render(); });
}
function hqMedia(p) { if (!p) return ''; const src = p.isVideo ? p.thumb : p.media; return src ? `<a href="${p.isVideo ? esc(p.media) : '#/p/' + p.id}" target="${p.isVideo ? '_blank' : ''}"><img class="media-sm" src="${esc(src)}" alt=""></a>` : ''; }
document.addEventListener('click', async (e) => { if (!e.target.closest('#scann')) return; e.target.closest('#scann').disabled = true; try { const r = await api('/api/admin/scan-names', { method: 'POST' }); toast(t('scan_done', { n: r.found })); render(); } catch (err) { toast(errText(err)); } });
async function hqReports(box) {
  const status = S.query.get('status') || 'open';
  const { reports } = await api('/api/admin/reports?status=' + status);
  box.innerHTML = `<div class="pad" style="padding-bottom:0">${S.me.role === 'owner' ? `<button class="btn sm" id="scann" style="margin-bottom:10px">${ic('i-shield')} ${t('scan_names')}</button>` : ''}<div class="seg">${['open', 'resolved', 'dismissed'].map((k) => `<button data-st="${k}" class="${status === k ? 'on' : ''}">${t('st_' + k)}</button>`).join('')}</div></div>
    ${reports.length ? reports.map((r) => `<div class="card"><div class="row" style="align-items:flex-start;gap:12px">${hqMedia(r.post)}<div class="grow">
      <div class="row wrap" style="gap:6px"><span class="chip brand">${esc(t('reason_' + r.reason) || r.reason)}</span><span class="chip">${esc(t('type_' + r.type))}</span>${r.source === 'ai' ? `<span class="chip">${ic('i-bot')} AI</span>` : ''}${r.count > 1 ? `<span class="chip">${t('n_reports', { n: r.count })}</span>` : ''}</div>
      <div style="margin-top:6px">${r.author ? `<a href="#/u/${esc(r.author.username)}">${nameTag(r.author)}</a>` : ''} <span class="muted small">${esc(ago(r.createdAt))}</span></div>
      ${r.text ? `<div class="cap" style="margin-top:4px">${esc(r.text)}</div>` : ''}${r.details ? `<div class="muted small" style="margin-top:4px">“${esc(r.details)}”</div>` : ''}
      ${r.post && r.post.status !== 'ready' ? `<div class="small" style="color:var(--danger)">${t('status_' + r.post.status)}</div>` : ''}
      ${r.ai ? `<div class="report-ai">${ic('i-bot')}<span>${esc(r.ai)}</span></div>` : ''}${r.decision ? `<div class="small muted" style="margin-top:6px">${t('decision')}: <b>${esc(r.decision)}</b></div>` : ''}</div></div>
      ${r.status === 'open' ? `<div class="acts-row"><button class="btn sm danger" data-rd="remove" data-id="${r.id}">${t('act_remove')}</button><button class="btn sm" data-rd="warn" data-id="${r.id}">${t('act_warn')}</button><button class="btn sm ok" data-rd="dismiss" data-id="${r.id}">${t('act_dismiss')}</button>${r.author ? `<a class="btn sm" href="#/hq?tab=users&q=${esc(r.author.username)}">${t('act_user')}</a>` : ''}</div>`
        : r.post && ['removed', 'hidden'].includes(r.post.status) ? `<div class="acts-row"><button class="btn sm" data-restore="${r.post.id}">${t('restore')}</button></div>` : ''}</div>`).join('')
      : empty('i-check', t('inbox_zero'), t('inbox_zero_text'))}`;
  box.onclick = async (e) => {
    const s = e.target.closest('[data-st]'); if (s) return go('/hq?tab=reports&status=' + s.dataset.st);
    const d = e.target.closest('[data-rd]');
    if (d) { try { await api('/api/admin/reports/' + d.dataset.id, { method: 'POST', body: { action: d.dataset.rd } }); toast(t('done')); hqReports(box); } catch (err) { toast(errText(err)); } }
    const rs = e.target.closest('[data-restore]'); if (rs) { await api(`/api/admin/posts/${rs.dataset.restore}/restore`, { method: 'POST' }); toast(t('done')); hqReports(box); }
  };
}
async function hqAppeals(box) {
  const { appeals } = await api('/api/admin/appeals');
  box.innerHTML = `<div class="banner" style="background:var(--bg2)">${ic('i-users')}<span>${t('appeals_human')}</span></div>` + (appeals.length ? appeals.map((a) => `<div class="card">
    <div class="row" style="align-items:flex-start;gap:12px">${a.context?.post ? hqMedia(a.context.post) : ''}<div class="grow">
      <div class="row wrap" style="gap:6px"><span class="chip brand">${t('appeal_' + a.type)}</span><a href="#/u/${esc(a.user.username)}">${nameTag(a.user)}</a><span class="muted small">${esc(ago(a.createdAt))}</span></div>
      <div class="cap" style="margin-top:6px">“${esc(a.text)}”</div>
      ${a.context?.banReason ? `<div class="report-ai">${ic('i-hq')}<span>${esc(a.context.banReason)}</span></div>` : ''}${a.context?.post?.ai ? `<div class="report-ai">${ic('i-bot')}<span>${esc(a.context.post.ai)}</span></div>` : ''}${a.context?.comment ? `<div class="report-ai">${ic('i-chat')}<span>${esc(a.context.comment)}</span></div>` : ''}
    </div></div>
    <input class="input" style="margin-top:10px" data-note="${a.id}" placeholder="${t('note_to_user')}">
    <div class="acts-row"><button class="btn sm ok" data-ad="overturn" data-id="${a.id}">${t('appeal_overturn')}</button><button class="btn sm danger" data-ad="uphold" data-id="${a.id}">${t('appeal_uphold')}</button></div></div>`).join('') : empty('i-check', t('inbox_zero'), ''));
  box.onclick = async (e) => {
    const d = e.target.closest('[data-ad]'); if (!d) return;
    try { await api('/api/admin/appeals/' + d.dataset.id, { method: 'POST', body: { decision: d.dataset.ad, note: $(`[data-note="${d.dataset.id}"]`).value } }); toast(t('done')); hqAppeals(box); } catch (err) { toast(errText(err)); }
  };
}
async function hqVerify(box) {
  const { requests } = await api('/api/admin/verify');
  box.innerHTML = requests.length ? requests.map((r) => `<div class="card"><div class="row">${av(r.user, 44)}<div class="grow"><a href="#/u/${esc(r.user.username)}">${nameTag(r.user)}</a><div class="muted small">${esc(t('cat_' + r.category))} · ${t('n_followers', { n: nf(r.followers) })} · ${t('n_days_old', { n: r.ageDays })}</div></div></div>
    <div class="cap" style="margin-top:8px">${esc(r.reason)}</div>
    <div class="small" style="margin-top:6px">${r.links.split(/\s+/).filter((l) => /^https:\/\//.test(l)).map((l) => `<a href="${esc(l)}" target="_blank" rel="noopener nofollow" style="color:var(--blue);display:block;overflow-wrap:anywhere">${esc(l)}</a>`).join('') || esc(r.links)}</div>
    ${r.ai ? `<div class="report-ai">${ic('i-bot')}<span><b>AI Verify:</b> ${esc(r.ai)}</span></div>` : ''}
    ${r.aiCheck ? `<div class="report-ai">${ic('i-bot')}<span><b>AI Verify:</b> ${esc(r.aiCheck.summary || '')}${r.aiCheck.nameOnDocument ? ` · ${t('name_on_doc')}: <b>${esc(r.aiCheck.nameOnDocument)}</b>` : ''}</span></div>` : ''}
    ${r.method === 'links' ? `<div class="banner small">${t('vm_hq', { code: esc(r.code || '') })}${r.aiCheck?.codeFoundAt ? `<br>✓ ${t('vm_hq_found')} ${esc(r.aiCheck.codeFoundAt)}` : `<br>${t('vm_hq_notfound')}`}</div>` : ''}
    ${r.hasProof ? (S.me.role === 'owner' ? `<div class="proof-view" data-proof="${r.id}" data-blurred="${r.docBlurred ? 1 : 0}"><button class="btn sm" data-showproof="${r.id}">${ic('i-lock')} ${t('show_proof')}</button></div><p class="hint">${t('verify_check_hint')}</p>` : `<p class="hint">${t('verify_owner_only')}</p>`) : `<p class="hint" style="color:var(--danger)">${t('verify_no_proof')}</p>`}
    ${S.me.role === 'owner' ? `<input class="input" style="margin-top:10px" data-label="${r.id}" placeholder="${t('badge_label_ph')}" maxlength="40">
    <div class="acts-row"><button class="btn sm blue" data-vd="approve" data-id="${r.id}">${ic('i-check')}${t('approve')}</button><button class="btn sm danger" data-vd="reject" data-id="${r.id}">${t('reject')}</button></div>` : ''}</div>`).join('') : empty('i-check', t('inbox_zero'), '');
  box.onclick = async (e) => {
    const sp = e.target.closest('[data-showproof]');
    if (sp) {
      const id = sp.dataset.showproof, holder = box.querySelector(`[data-proof="${id}"]`);
      const vs = await api('/api/admin/vault');
      if (!vs.unlocked) { if (!vs.set) return go('/hq/user/' + S.me.id); const pw = await new Promise((res) => { const s2 = openSheet(`<h3>${t('vault_locked')}</h3><div class="body"><input class="input" type="password" id="vpw" placeholder="${t('vault_password')}"><div style="height:8px"></div><button class="btn primary block" id="vpo">${t('vault_open')}</button></div>`); s2.querySelector('#vpo').onclick = () => { const v = $('#vpw').value; closeSheet(); res(v); }; }); try { await api('/api/admin/vault/unlock', { method: 'POST', body: { password: pw } }); } catch (err) { return toast(errText(err)); } }
      try {
        const get = async (w) => { const r = await fetch(`/api/admin/verify/${id}/${w}`, { headers: { 'x-kring': '1' } }); if (!r.ok) throw new Error('err'); return URL.createObjectURL(await r.blob()); };
        const [vu, du] = await Promise.all([get('video'), get('doc').catch(() => null)]);
        const blurred = box.querySelector(`[data-proof="${id}"]`)?.dataset.blurred === '1';
        holder.innerHTML = `<video src="${vu}" controls playsinline></video>${du ? `<img src="${du}" alt="" class="${blurred ? 'doc-blurred' : ''}" draggable="false" oncontextmenu="return false">` : ''}${blurred ? `<p class="small muted">${t('doc_auto_blurred')}</p>` : ''}`;
        setTimeout(() => { URL.revokeObjectURL(vu); if (du) URL.revokeObjectURL(du); }, 10 * 60e3);
      } catch { toast(t('err_error')); }
      return;
    }
    const d = e.target.closest('[data-vd]'); if (!d) return;
    try { await api('/api/admin/verify/' + d.dataset.id, { method: 'POST', body: { decision: d.dataset.vd, label: $(`[data-label="${d.dataset.id}"]`).value } }); toast(t('done')); hqVerify(box); } catch (err) { toast(errText(err)); }
  };
}
async function hqUsers(box) {
  const owner = S.me.role === 'owner';
  const q = S.query.get('q') || '', filter = S.query.get('filter') || '';
  box.innerHTML = `${owner ? `<div class="pad" style="padding-bottom:0"><button class="btn sm danger" id="rmai">${ic('i-bot')}${t('remove_ai_users')}</button></div>` : ''}<div class="pad row wrap"><input class="input grow" id="uq" type="search" value="${esc(q)}" placeholder="${t('search_users')}"><select class="input" id="uf" style="width:auto">${['', 'banned', 'staff', 'verified'].map((f) => `<option value="${f}" ${filter === f ? 'selected' : ''}>${t('filter_' + (f || 'all'))}</option>`).join('')}</select></div><div id="ul"><div class="spin"></div></div>`;
  const { users } = await api(`/api/admin/users?q=${encodeURIComponent(q)}&filter=${filter}`);
  $('#ul').innerHTML = users.map((u) => `<div class="card"><div class="row">${av(u, 44)}<div class="grow"><a href="#/u/${esc(u.username)}">${nameTag(u)}</a>
      <div class="muted small">${esc(u.displayName)}${u.email ? ' · ' + esc(u.email) : ''} · ${t('age_n', { n: u.age })} · ${t('joined', { d: dateStr(u.createdAt) })}</div>${u.recoveryEmail || u.phone ? `<div class="muted small">${ic('i-shield')} ${t('recovery_title')}: ${esc([u.recoveryEmail, u.phone].filter(Boolean).join(' · '))}</div>` : ''}
      <div class="row wrap" style="gap:6px;margin-top:4px">${u.role !== 'user' ? `<span class="chip brand">${t('role_' + u.role)}</span>` : ''}${u.banned ? `<span class="chip" style="color:var(--danger)">${u.banned.permanent ? t('banned_perm') : t('banned_until', { d: dateStr(u.banned.until) })}</span>` : ''}${u.warnings ? `<span class="chip">${t('n_warnings', { n: u.warnings })}</span>` : ''}${u.strikes ? `<span class="chip">${t('n_strikes', { n: u.strikes })}</span>` : ''}${u.plus ? '<span class="plus-tag">K+</span>' : ''}</div></div></div>
    ${u.banned?.reason ? `<div class="report-ai">${ic('i-hq')}<span>${esc(u.banned.reason)}</span></div>` : ''}
    ${u.role === 'owner' || (u.role === 'mod' && !owner) || u.id === S.me.id ? '' : `<div class="acts-row">
      ${u.banned ? `<button class="btn sm ok" data-u="unban" data-id="${u.id}">${t('unban')}</button>` : `<button class="btn sm danger" data-u="ban" data-id="${u.id}">${t('ban')}</button>`}
      <button class="btn sm" data-u="warn" data-id="${u.id}">${t('act_warn')}</button>
      <button class="btn sm" data-u="badge" data-id="${u.id}" data-v="${u.verified ? 0 : 1}">${u.verified ? t('remove_badge') : t('give_badge')}</button>
      ${S.me.role === 'owner' ? `<button class="btn sm" data-u="reset" data-id="${u.id}">${t('reset_link')}</button>` : ''}
      ${owner ? `<button class="btn sm" data-u="role" data-id="${u.id}" data-v="${u.role === 'mod' ? 'user' : 'mod'}">${u.role === 'mod' ? t('remove_mod') : t('make_mod')}</button>
        <select class="input sm-select" data-label-u="${u.id}"><option value="">${t('acct_person')}</option><option value="business" ${u.label === 'business' || u.label === 'official' ? 'selected' : ''}>${t('acct_business')}</option><option value="political" ${u.label === 'political' ? 'selected' : ''}>${t('acct_political')}</option><option value="helper" ${u.label === 'helper' ? 'selected' : ''}>${t('label_helper')}</option></select>
        <a class="btn sm" href="#/hq/user/${u.id}">${ic('i-lock')} ${t('user_data')}</a><button class="btn sm" data-u="plus" data-id="${u.id}">Kring+</button><button class="btn sm" data-u="ai" data-id="${u.id}" data-v="${u.ai ? 0 : 1}">${u.ai ? t('unmark_ai') : t('mark_ai')}</button><button class="btn sm danger" data-u="delete" data-id="${u.id}" data-name="${esc(u.username)}">${t('delete_account')}</button>` : ''}</div>`}</div>`).join('') || `<p class="center muted pad">${t('no_results')}</p>`;
  $('#rmai')?.addEventListener('click', async () => { if (await confirmSheet(t('remove_ai_users'), t('remove_ai_users_q'), t('delete'))) { const r = await api('/api/admin/ai-users', { method: 'DELETE' }); toast(t('removed_n', { n: r.removed })); hqUsers(box); } });
  let tm; $('#uq').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => go(`/hq?tab=users&q=${encodeURIComponent(e.target.value)}&filter=${$('#uf').value}`), 400); };
  $('#uf').onchange = (e) => go(`/hq?tab=users&q=${encodeURIComponent($('#uq').value)}&filter=${e.target.value}`);
  const reload = () => hqUsers(box);
  $('#ul').onchange = async (e) => { const s = e.target.closest('[data-label-u]'); if (s) { await api(`/api/admin/users/${s.dataset.labelU}/label`, { method: 'POST', body: { label: s.value } }); toast(t('done')); } };
  $('#ul').onclick = async (e) => {
    const b = e.target.closest('[data-u]'); if (!b) return;
    const id = b.dataset.id, act = b.dataset.u;
    try {
      if (act === 'ban') {
        const s = openSheet(`<h3>${t('ban')}</h3><div class="body"><label class="field"><span>${t('ban_length')}</span><select class="input" id="bd">${[1, 3, 7, 30, 365].map((d) => `<option value="${d}" ${d === 7 ? 'selected' : ''}>${t('n_days', { n: d })}</option>`).join('')}<option value="perm">${t('banned_perm')}</option></select></label>
          <label class="field"><span>${t('reason')}</span><textarea class="input" id="br" maxlength="300" placeholder="${t('ban_reason_ph')}"></textarea></label>
          <label class="row" style="margin-bottom:14px"><input type="checkbox" id="be"> <span class="small">${t('ban_email')}</span></label><button class="btn danger block" id="bgo">${t('ban')}</button></div>`);
        s.querySelector('#bgo').onclick = async () => { const perm = $('#bd').value === 'perm'; await api(`/api/admin/users/${id}/ban`, { method: 'POST', body: { days: Number($('#bd').value), permanent: perm, reason: $('#br').value, banEmail: perm && $('#be').checked } }); closeSheet(); toast(t('done')); reload(); };
        return;
      }
      if (act === 'warn') {
        const s = openSheet(`<h3>${t('act_warn')}</h3><div class="body"><label class="field"><span>${t('reason')}</span><textarea class="input" id="wr" maxlength="300" autofocus></textarea></label><button class="btn primary block" id="wgo">${t('send')}</button></div>`);
        s.querySelector('#wgo').onclick = async () => { await api(`/api/admin/users/${id}/warn`, { method: 'POST', body: { reason: $('#wr').value } }); closeSheet(); toast(t('done')); reload(); };
        return;
      }
      if (act === 'plus') {
        const s = openSheet(`<h3>Kring+</h3><div class="body"><label class="field"><span>${t('plus_days')}</span><select class="input" id="pd">${[0, 30, 90, 365].map((d) => `<option value="${d}">${d ? t('n_days', { n: d }) : t('plus_remove')}</option>`).join('')}</select></label><button class="btn primary block" id="pgo">${t('save_btn')}</button></div>`);
        s.querySelector('#pgo').onclick = async () => { await api(`/api/admin/users/${id}/plus`, { method: 'POST', body: { days: Number($('#pd').value) } }); closeSheet(); toast(t('done')); reload(); };
        return;
      }
      if (act === 'ai') await api(`/api/admin/users/${id}/ai`, { method: 'POST', body: { ai: b.dataset.v === '1' } });
      if (act === 'unban') await api(`/api/admin/users/${id}/unban`, { method: 'POST', body: {} });
      if (act === 'badge') await api(`/api/admin/users/${id}/verify`, { method: 'POST', body: { verified: b.dataset.v === '1' } });
      if (act === 'role') await api(`/api/admin/users/${id}/role`, { method: 'POST', body: { role: b.dataset.v } });
      if (act === 'reset') { const r = await api(`/api/admin/users/${id}/reset-link`, { method: 'POST' }); const link = location.origin + r.path; openSheet(`<h3>${t('reset_link')}</h3><div class="body"><p class="muted small">${t('reset_link_text')}</p><input class="input" value="${esc(link)}" readonly><div style="height:10px"></div><button class="btn primary block" id="cpl">${t('copy')}</button></div>`); $('#cpl').onclick = async () => { try { await navigator.clipboard.writeText(link); toast(t('copied')); } catch {} }; return; }
      if (act === 'delete') { if (!(await confirmSheet(t('delete_account'), t('admin_delete_q', { u: b.dataset.name }), t('delete_forever')))) return; await api(`/api/admin/users/${id}`, { method: 'DELETE', body: {} }); }
      toast(t('done')); reload();
    } catch (err) { toast(errText(err)); }
  };
}
async function hqSounds(box) {
  const { sounds } = await api('/api/sounds');
  box.innerHTML = `<div class="card" style="background:var(--grad);color:#fff;border:0"><h4>Kring Sounds</h4><p style="margin:0">${t('sounds_admin_intro')}</p></div>
    <div class="card"><h4>${t('add_sound')}</h4>
      <label class="field"><span>${t('sound_title')}</span><input class="input" id="st" maxlength="80"></label>
      <label class="field"><span>${t('sound_artist')}</span><input class="input" id="sa" maxlength="80"></label>
      <label class="field"><span>${t('sound_license')}</span><input class="input" id="sli" maxlength="120" placeholder="CC0, own work…"></label>
      <label class="field"><span>${t('audio_file')}</span><input class="input" type="file" id="sf" accept="audio/*"></label>
      <button class="btn primary block" id="sgo">${t('add_sound')}</button></div>
    <div class="list">${sounds.map((x) => `<div class="li"><button class="ib" data-play="${esc(x.url)}">${ic('i-play')}</button><div class="t"><b>${esc(x.title)}</b><small>${esc(x.artist || '')} · ${Math.round(x.duration || 0)}s${x.license ? ' · ' + esc(x.license) : ''}</small></div><button class="btn sm danger" data-del="${x.id}">${t('delete')}</button></div>`).join('')}</div><audio id="prev"></audio>`;
  box.onclick = async (e) => {
    const p = e.target.closest('[data-play]'); if (p) { const a = $('#prev'); a.src = p.dataset.play; a.play().catch(() => {}); }
    const d = e.target.closest('[data-del]'); if (d && (await confirmSheet(t('delete'), t('delete_sound_q'), t('delete')))) { await api('/api/admin/sounds/' + d.dataset.del, { method: 'DELETE' }); hqSounds(box); }
    if (e.target.closest('#sgo')) {
      const f = $('#sf').files[0]; if (!f || !$('#st').value.trim()) return toast(t('err_bad_request'));
      const fd = new FormData(); fd.append('title', $('#st').value); fd.append('artist', $('#sa').value); fd.append('license', $('#sli').value); fd.append('file', f);
      const dur = await new Promise((res) => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => res(a.duration || 0); a.onerror = () => res(0); a.src = URL.createObjectURL(f); });
      fd.append('duration', dur);
      try { await upload('/api/admin/sounds', fd); toast(t('done')); hqSounds(box); } catch (err) { toast(errText(err)); }
    }
  };
}
// Business details (KVK): needed before Kring may sell ads or insights.
async function businessCard(el, after) {
  const { raw } = await api('/api/admin/business'); const b = raw || {}, ok = /^\d{8}$/.test(b.kvk || '');
  el.innerHTML = `<div class="card ${ok ? '' : 'warn-card'}"><h4>${ic('i-shield')} ${t('biz_title')}</h4><p class="small" style="margin-top:0">${t(ok ? 'biz_ok' : 'biz_needed')}</p>
    <label class="field"><span>${t('biz_name')}</span><input class="input" id="bzn" maxlength="80" value="${esc(b.name || '')}"></label>
    <label class="field"><span>${t('biz_kvk')}</span><input class="input" id="bzk" inputmode="numeric" maxlength="8" placeholder="12345678" value="${esc(b.kvk || '')}"></label>
    <label class="field"><span>${t('biz_btw')}</span><input class="input" id="bzb" maxlength="14" placeholder="NL123456789B01" value="${esc(b.btw || '')}"></label>
    <label class="field"><span>${t('biz_address')}</span><input class="input" id="bza" maxlength="160" value="${esc(b.address || '')}"></label>
    <label class="field"><span>${t('biz_email')}</span><input class="input" id="bze" type="email" maxlength="120" value="${esc(b.email || '')}"></label>
    <p class="hint">${t('biz_hint')}</p><div class="err" id="bzerr"></div><button class="btn primary sm" id="bzs">${t('save')}</button></div>`;
  el.querySelector('#bzs').onclick = async () => { try { await api('/api/admin/business', { method: 'POST', body: { name: $('#bzn').value, kvk: $('#bzk').value, btw: $('#bzb').value, address: $('#bza').value, email: $('#bze').value } }); S.config = await api('/api/config'); toast(t('saved_settings')); after?.(); } catch (err) { $('#bzerr').textContent = errText(err); } };
  return ok;
}
// Algorithm health from real data, and an A/B test of new weights (half of the users get version B).
async function hqAlgo(box) {
  const d = await api('/api/admin/algo');
  const DEF = { close: 0.5, interest: 1.4, quality: 0.8, picked: 1, seen: 0.15, freshH: 72 };
  const rows = [['people', 'algo_people'], ['views', 'algo_views'], ['likeRate', 'algo_like'], ['saveRate', 'algo_save'], ['shareRate', 'algo_share'], ['spinCompletion', 'algo_complete'], ['skipRate', 'algo_skip'], ['avgWatchS', 'algo_watch'], ['rewatches', 'algo_rewatch']];
  const fmt = (k, v) => (v === null || v === undefined ? '–' : /Rate|Completion/.test(k) ? v + '%' : k === 'avgWatchS' ? v + ' s' : nf(v));
  const better = (k, a, b) => (a == null || b == null || a === b ? '' : (k === 'skipRate' ? b < a : b > a) ? 'up' : 'down');
  const max = Math.max(1, ...d.daily.map((x) => x.likeRate), ...d.daily.map((x) => x.skipRate));
  const bars = d.daily.map((x) => `<div class="ab-day" title="${x.day}: ${x.views} views, ${x.likeRate}% likes, ${x.skipRate}% skips"><i class="lk" style="height:${(x.likeRate / max) * 100}%"></i><i class="sk" style="height:${(x.skipRate / max) * 100}%"></i><small>${x.day.slice(3)}</small></div>`).join('');
  const W = { ...DEF, ...d.weights.A }, B = d.weights.B;
  const field = (k) => `<label class="field ab-f"><span>${t('algo_w_' + k)}</span><input class="input" type="number" step="0.05" data-w="${k}" value="${B?.[k] ?? W[k]}"></label>`;
  const hist = (d.history || []).slice(0, 8).map((h) => `<div class="statrow"><span>${new Date(h.at).toLocaleDateString(S.lang)} · ${Object.entries(h.weights).map(([k, v]) => t('algo_w_' + k) + ' → ' + v).join(', ')}</span><small class="${h.result === 'kept' ? 'up' : ''}">${t(h.result === 'kept' ? 'algo_kept' : 'algo_dropped')}</small></div>`).join('');
  box.innerHTML = `<div class="pad">
    <div class="card"><label class="row" style="gap:10px;align-items:center"><span class="grow"><b>${t('algo_auto')}</b><br><small class="muted">${t('algo_auto_text')}</small></span><span class="switch"><input type="checkbox" id="abauto" ${d.auto ? 'checked' : ''}><i></i></span></label>
      ${hist ? `<h4 style="margin:14px 0 4px">${t('algo_history')}</h4>${hist}` : ''}</div>
    <div class="card"><h4>${ic('i-star')} ${t('algo_title')}</h4><p class="small" style="margin-top:0">${t('algo_text')}</p>
      <div class="ab-chart">${bars}</div><p class="hint"><span class="lg-dot lk"></span> ${t('algo_like')} &nbsp; <span class="lg-dot sk"></span> ${t('algo_skip')}</p></div>
    <div class="card"><h4>${t(B ? 'algo_ab_running' : 'algo_ab_none')}</h4>${B ? `<p class="small muted">${t('algo_ab_since', { d: new Date(d.since).toLocaleDateString(S.lang) })}</p>` : ''}
      <table class="ab-table"><tr><th></th><th>A ${t('algo_current')}</th>${B ? `<th>B ${t('algo_test')}</th>` : ''}</tr>
      ${rows.map(([k, l]) => `<tr><td>${t(l)}</td><td>${fmt(k, d.A?.[k])}</td>${B ? `<td class="${better(k, d.A?.[k], d.B?.[k])}">${fmt(k, d.B?.[k])}</td>` : ''}</tr>`).join('')}</table>
      <p class="hint">${t('algo_ab_hint')}</p>
      <details ${B ? '' : 'open'}><summary>${t(B ? 'algo_change_b' : 'algo_start')}</summary><div class="ab-grid">${Object.keys(DEF).map(field).join('')}</div><p class="hint">${t('algo_w_help')}</p>
        <button class="btn primary sm" id="abgo">${t(B ? 'algo_change_b' : 'algo_start')}</button></details>
      ${B ? `<div class="row" style="gap:8px;margin-top:12px"><button class="btn sm primary" id="abpro">${t('algo_promote')}</button><button class="btn sm" id="abstop">${t('algo_stop')}</button></div>` : ''}</div></div>`;
  const send = async (action, weights, on) => { try { await api('/api/admin/algo', { method: 'POST', body: { action, weights, on } }); toast(t('done')); hqAlgo(box); } catch (err) { toast(errText(err)); } };
  $('#abauto').onchange = (e) => send('auto', undefined, e.target.checked);
  $('#abgo').onclick = () => { const w = {}; $$('[data-w]', box).forEach((i) => { if (Number(i.value) !== W[i.dataset.w]) w[i.dataset.w] = Number(i.value); }); if (!Object.keys(w).length) return toast(t('algo_same')); send('test', w); };
  $('#abpro')?.addEventListener('click', async () => { if (await confirmSheet(t('algo_promote'), t('algo_promote_q'), t('algo_promote'))) send('promote'); });
  $('#abstop')?.addEventListener('click', () => send('stop'));
}
async function hqBackups(box) {
  const d = await api('/api/admin/backups');
  const fmt = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  box.innerHTML = `<div class="pad"><div class="card"><h4>${ic('i-shield')} ${t('bk_title')}</h4><p class="small" style="margin-top:0">${t('bk_text')}</p>
    ${d.vaultSet ? '' : `<p class="banner small">${t('bk_need_vault')}</p>`}<button class="btn sm" id="bknow">${t('bk_now')}</button></div>
    <div class="card">${d.backups.length ? d.backups.map((b) => `<div class="statrow"><span>${new Date(b.createdAt).toLocaleString(S.lang)}</span><small>${b.rows} ${t('bk_rows')} · ${fmt(b.bytes)}</small>${d.vaultSet ? `<button class="btn sm" data-bkdl="${b.id}">${ic('i-download')}</button>` : ''}</div>`).join('') : `<p class="small muted">${t('bk_none')}</p>`}</div>
    <div class="card"><h4>${t('bk_restore')}</h4><p class="small" style="margin-top:0">${t('bk_restore_text')}</p>
      <input class="input" type="file" id="bkfile" accept=".kringbackup"><div style="height:8px"></div>
      <input class="input" id="bkconf" placeholder="${t('bk_type_confirm')}" autocapitalize="characters"><div class="err" id="bkerr"></div>
      <button class="btn sm danger" id="bkrest" ${d.vaultSet ? '' : 'disabled'}>${t('bk_restore')}</button></div></div>`;
  const askPw = () => new Promise((resolve) => { const s2 = openSheet(`<h3>${t('vault_password')}</h3><div class="body"><input class="input" type="password" id="bkpw" autocomplete="current-password"><div style="height:8px"></div><button class="btn primary block" id="bkok">${t('continue')}</button></div>`);
    s2.querySelector('#bkok').onclick = () => { const v = s2.querySelector('#bkpw').value; closeSheet(); resolve(v); }; });
  $('#bknow').onclick = async (e) => { e.target.disabled = true; try { await api('/api/admin/backups', { method: 'POST' }); toast(t('done')); hqBackups(box); } catch (err) { toast(errText(err)); e.target.disabled = false; } };
  box.onclick = async (e) => {
    const dl = e.target.closest('[data-bkdl]'); if (!dl) return;
    const pw = await askPw(); if (!pw) return;
    const r = await fetch(`/api/admin/backups/${dl.dataset.bkdl}/download`, { method: 'POST', headers: { 'x-kring': '1', 'content-type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); return toast(errText({ code: j.error })); }
    const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
    a.href = url; a.download = (r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'kring.kringbackup'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3);
  };
  $('#bkrest').onclick = async () => {
    const f = $('#bkfile').files[0]; if (!f) return ($('#bkerr').textContent = t('bk_pick_file'));
    if (!['HERSTEL', 'RESTORE'].includes($('#bkconf').value.trim().toUpperCase())) return ($('#bkerr').textContent = t('bk_type_confirm'));
    const pw = await askPw(); if (!pw) return;
    const fd = new FormData(); fd.append('file', f); fd.append('confirm', $('#bkconf').value.trim().toUpperCase()); fd.append('password', pw);
    try { const r = await api('/api/admin/backups/restore', { method: 'POST', form: fd }); toast(t('bk_restored', { n: r.rows })); await refreshMe(); hqBackups(box); } catch (err) { $('#bkerr').textContent = errText(err); }
  };
}
async function hqInsights(el) {
  const top = document.createElement('div'); el.before(top);
  if (!(await businessCard(top, () => { top.remove(); hqInsights(el); }))) { el.innerHTML = ''; return; }
  const d = await api('/api/admin/insights').catch(() => null); if (!d) return; top.remove();
  el.innerHTML = `<div class="card"><h4>${t('ins_title')}</h4><p class="small muted" style="margin-top:0">${t('ins_text', { n: d.minGroup })}</p>
    ${d.groups.length ? d.groups.map((g) => `<div class="statrow"><span>${esc(g.age)} · ${esc(g.country)} · ${g.people}</span><small>${g.topics.map((x) => '#' + esc(x.tag) + ' ' + x.share + '%').join(', ') || '—'}</small></div>`).join('') : `<p class="small muted">${t('ins_none', { n: d.minGroup, c: d.consenting })}</p>`}
    ${d.groups.length ? `<a class="btn sm" href="/api/admin/insights?format=csv" download>${ic('i-download')} CSV</a>` : ''}</div>`;
}
async function hqStats(box) {
  const d = await api('/api/admin/stats?days=' + (S.query.get('days') || 14));
  setTimeout(() => { if (box.isConnected) { const el = document.createElement('div'); el.className = 'pad'; box.appendChild(el); hqInsights(el); } }, 0);
  const tot = d.perDay.reduce((a, x) => ({ v: a.v + x.visitors, p: a.p + x.views, ms: a.ms + x.ms * x.views }), { v: 0, p: 0, ms: 0 });
  const max = Math.max(1, ...d.perDay.map((x) => x.visitors));
  const fmtMs = (ms) => { const s = Math.round((ms || 0) / 1000); return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's'; };
  const bars = (rows, label) => rows.length ? rows.map((r) => `<div class="statrow"><span>${esc(label(r.k))}</span><i style="width:${Math.round((r.n / Math.max(...rows.map((x) => x.n))) * 100)}%"></i><b>${nf(r.n)}</b></div>`).join('') : `<p class="muted small">${t('nothing_yet')}</p>`;
  box.innerHTML = `<div class="pad" style="padding-bottom:0"><div class="seg">${[7, 14, 30, 90].map((n) => `<button data-days="${n}" class="${d.days === n ? 'on' : ''}">${t('n_days', { n })}</button>`).join('')}</div></div>
    <div class="kpis"><div class="kpi"><b>${nf(tot.v)}</b><span>${t('st_visitors')}</span></div><div class="kpi"><b>${nf(tot.p)}</b><span>${t('st_views')}</span></div><div class="kpi"><b>${fmtMs(tot.p ? tot.ms / tot.p : 0)}</b><span>${t('st_time')}</span></div><div class="kpi"><b>${d.consent.yes}/${d.consent.total}</b><span>${t('st_consent')}</span></div></div>
    <div class="card"><h4>${t('st_visitors_day')}</h4><div class="daychart">${d.perDay.map((x) => `<div title="${esc(x.day)}: ${x.visitors}"><i style="height:${Math.round((x.visitors / max) * 100)}%"></i><span>${esc(x.day.slice(8))}</span></div>`).join('') || `<p class="muted small">${t('nothing_yet')}</p>`}</div></div>
    <div class="card"><h4>${t('st_pages')}</h4>${bars(d.pages.map((p) => ({ k: p.page, n: p.n })), (k) => k)}</div>
    <div class="card"><h4>${t('st_devices')}</h4>${bars(d.devices, (k) => t('dev_' + k))}</div>
    <div class="card"><h4>${t('st_countries')}</h4>${bars(d.countries, (k) => countryName(k))}</div>
    <div class="card"><h4>${t('language')}</h4>${bars(d.langs, (k) => LANG_NAMES[k] || k)}</div>
    <div class="card"><h4>${t('st_regions')}</h4>${bars(d.regions || [], (k) => { const [c, r] = k.split(' · '); return countryName(c) + ' · ' + r; })}</div>
    <div class="card"><h4>${t('st_interests')}</h4>${bars(d.interests || [], (k) => '#' + k)}</div>
    <div class="card"><h4>${t('st_liked_countries')}</h4>${bars(d.likedCountries || [], (k) => countryName(k))}</div>
    ${d.engagement ? `<div class="kpis">${Object.entries(d.engagement).map(([k, v]) => `<div class="kpi"><b>${nf(v)}</b><span>${t('st_' + k)}</span></div>`).join('')}</div>` : ''}
    <p class="muted small pad">${t('st_note')} ${t('st_note_geo')}</p>`;
  box.onclick = (e) => { const x = e.target.closest('[data-days]'); if (x) go('/hq?tab=stats&days=' + x.dataset.days); };
}
async function hqLog(box) {
  const who = S.query.get('who') || '';
  const { log } = await api('/api/admin/log?who=' + who);
  box.innerHTML = `<div class="pad" style="padding-bottom:6px"><div class="seg">${[['', 'all'], ['ai', 'ai'], ['humans', 'humans']].map(([k, l]) => `<button data-w="${k}" class="${who === k ? 'on' : ''}">${t('log_' + l)}</button>`).join('')}</div></div>
    ${log.map((l) => `<div class="log-li"><b>${l.actor_id ? '' : '🤖 '}${esc(l.actor_name)}</b> · ${esc(l.action)} ${l.target ? `<b>${esc(l.target)}</b>` : ''}<small>${l.details ? esc(l.details) + ' · ' : ''}${esc(new Date(l.created_at).toLocaleString(S.lang))}</small></div>`).join('') || `<p class="pad muted">${t('nothing_yet')}</p>`}`;
  box.onclick = (e) => { const w = e.target.closest('[data-w]'); if (w) go('/hq?tab=log&who=' + w.dataset.w); };
}
async function hqAds(box) {
  if (!S.config?.business) { box.innerHTML = '<div class="pad" id="bzc"></div>'; await businessCard($('#bzc'), () => hqAds(box)); return; }
  const { ads } = await api('/api/admin/ads');
  box.innerHTML = `<div class="card" style="background:var(--grad);color:#fff;border:0"><h4>${t('ads_title')}</h4><p style="margin:0">${t('ads_intro')}</p></div>
    <div class="card"><h4>${t('new_ad')}</h4>
      <label class="field"><span>${t('advertiser')}</span><input class="input" id="adv" maxlength="60"></label>
      <label class="field"><span>${t('ad_media')}</span><input class="input" type="file" id="adf" accept="image/*,video/*"></label>
      <label class="field"><span>${t('ad_text')}</span><textarea class="input" id="adt" maxlength="500"></textarea></label>
      <div class="row wrap"><label class="field grow"><span>${t('ad_link')}</span><input class="input" id="adl" placeholder="https://"></label><label class="field" style="width:160px"><span>${t('ad_button')}</span><input class="input" id="adc" value="Learn more" maxlength="30"></label></div>
      <div class="row wrap"><label class="field grow"><span>${t('ad_countries')}</span><input class="input" id="adco" placeholder="nl, be, de"></label><label class="field grow"><span>${t('ad_langs')}</span><input class="input" id="adla" placeholder="nl, en"></label></div>
      <div class="row wrap"><label class="field grow"><span>${t('ad_place')}</span><select class="input" id="adp"><option value="both">${t('place_both')}</option><option value="feed">${t('place_feed')}</option><option value="reels">${t('place_reels')}</option></select></label>
        <label class="field grow"><span>${t('ad_start')}</span><input class="input" type="date" id="ads"></label><label class="field grow"><span>${t('ad_end')}</span><input class="input" type="date" id="ade"></label></div>
      <div class="bar" id="adbar" hidden><i></i></div><button class="btn primary block" id="adgo">${t('create_ad')}</button></div>
    ${ads.map((a) => `<div class="card"><div class="row" style="gap:12px;align-items:flex-start"><img class="media-sm" src="${esc(a.thumb || a.media)}" alt=""><div class="grow"><b>${esc(a.advertiser)}</b> ${a.active ? `<span class="chip" style="color:var(--ok)">${t('active')}</span>` : `<span class="chip">${t('paused')}</span>`}
      <div class="muted small">${esc(a.caption || '')}</div><div class="small" style="margin-top:6px">${t('ad_stats', { v: nf(a.impressions), c: nf(a.clicks), ctr: a.impressions ? ((a.clicks / a.impressions) * 100).toFixed(1) : '0' })}</div>
      <div class="muted small">${a.countries ? esc(a.countries.toUpperCase()) : t('everywhere')} · ${a.langs ? esc(a.langs) : t('all_langs')} · ${esc(t('place_' + a.placement))}</div></div></div>
      <div class="acts-row"><button class="btn sm" data-ad-tog="${a.id}" data-v="${a.active ? 0 : 1}">${a.active ? t('pause') : t('resume')}</button><button class="btn sm danger" data-ad-del="${a.id}">${t('delete')}</button></div></div>`).join('')}`;
  const day = (id) => { const v = $(id).value; if (!v) return ''; const [y, m, d] = v.split('-').map(Number); return String(new Date(y, m - 1, d).getTime()); };
  $('#adgo').onclick = async () => {
    const f = $('#adf').files[0]; if (!f || !$('#adv').value.trim()) return toast(t('ad_missing'));
    const fd = new FormData();
    for (const [k, id] of [['advertiser', '#adv'], ['caption', '#adt'], ['link', '#adl'], ['cta', '#adc'], ['countries', '#adco'], ['langs', '#adla'], ['placement', '#adp']]) fd.append(k, $(id).value);
    fd.append('startAt', day('#ads')); fd.append('endAt', day('#ade'));
    if (f.type.startsWith('video/')) {
      try { const m = await videoMeta(f); fd.append('file', f); fd.append('width', m.width); fd.append('height', m.height); if (m.thumb) fd.append('thumb', m.thumb, 'thumb.jpg'); } catch { return toast(t('err_bad_video')); }
    } else { try { fd.append('file', await shrink(f, 2048), 'ad.jpg'); } catch { return toast(t('err_bad_image')); } }
    $('#adbar').hidden = false; $('#adgo').disabled = true;
    try { await upload('/api/admin/ads', fd, (p) => { $('#adbar i').style.width = p * 100 + '%'; }); toast(t('done')); hqAds(box); } catch (e) { toast(errText(e)); $('#adgo').disabled = false; }
  };
  box.onclick = async (e) => {
    const tg = e.target.closest('[data-ad-tog]'), dl = e.target.closest('[data-ad-del]');
    if (tg) { await api('/api/admin/ads/' + tg.dataset.adTog, { method: 'POST', body: { active: tg.dataset.v === '1' } }); hqAds(box); }
    if (dl && (await confirmSheet(t('delete'), t('delete_ad_q'), t('delete')))) { await api('/api/admin/ads/' + dl.dataset.adDel, { method: 'DELETE' }); hqAds(box); }
  };
}

// ---------------------------------------------------------------- BANNED
async function bannedView() {
  const b = S.me.banned;
  let appeals = [];
  try { appeals = (await api('/api/appeals')).appeals.filter((a) => a.target_type === 'ban'); } catch {}
  const open = appeals.find((a) => a.status === 'open'), last = appeals[0];
  $('#app').innerHTML = `<div class="auth"><div class="auth-box" style="max-width:520px">
    <div class="brand"><svg><use href="#logo"/></svg><b>${t('banned_title')}</b><p>${b.permanent ? t('banned_perm_text') : t('banned_temp_text', { date: new Date(b.until).toLocaleString(S.lang) })}</p></div>
    <div class="card" style="margin:0 0 16px"><h4>${t('reason')}</h4><p style="margin:0">${esc(b.reason || '')}</p></div>
    ${open ? `<div class="banner">${t('appeal_pending')}</div>` : last && last.status === 'upheld' ? `<div class="banner">${t('appeal_upheld_text')}${last.decision ? ' “' + esc(last.decision) + '”' : ''}</div>` : `<button class="btn primary block" id="ap">${t('appeal')}</button>`}
    <div style="height:10px"></div><a class="btn block" href="/api/me/export" download="kring-data.json">${t('download_data')}</a>
    <div style="height:10px"></div><button class="btn block" id="lo">${t('logout')}</button>
    <p class="center small" style="margin-top:18px"><a href="#/legal/rules" style="color:var(--blue)">${t('community_rules')}</a></p></div></div>`;
  $('#ap')?.addEventListener('click', () => appealSheet('ban', 0));
  $('#lo').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); S.me = null; render(); };
}

// ---------------------------------------------------------------- AUTH
function heroHTML() {
  return `<div class="hero"><span class="blob" style="width:420px;height:420px;background:#ff2e63;left:-120px;top:-80px"></span><span class="blob" style="width:380px;height:380px;background:#ffb02e;right:-120px;bottom:-60px"></span>
    <div class="stack"><h2>${t('hero_1')}<br><em>${t('hero_2')}</em></h2><p>${t('hero_sub')}</p>
    <div class="phones">${[0, 1, 2].map((i) => `<div class="phone"><div class="tile" style="height:${[120, 160, 100][i]}px;background:linear-gradient(${120 + i * 60}deg,#ff2e63,#ff7a3d,#ffb02e)"></div><div class="tile" style="height:12px;width:70%;background:#2b2b35"></div><div class="tile" style="height:12px;width:45%;background:#2b2b35"></div></div>`).join('')}</div></div></div>`;
}
// ---------- install as an app (Android/desktop: real app icon, no Play Store needed; iPhone: add to Home Screen) ----------
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $$('[data-install]').forEach((b) => b.hidden = false); });
addEventListener('appinstalled', () => { installEvt = null; toast(t('app_installed')); });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
function installBtn(cls = 'btn block') { return isStandalone() ? '' : `<button class="${cls} install-btn" data-install type="button">${ic('i-download')} ${t('download_app')}</button>`; }
async function installApp() {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); if (r?.outcome === 'accepted') installEvt = null; return; }
  openSheet(`<h3>${t('download_app')}</h3><div class="body">
    ${isIOS() ? `<ol class="install-steps"><li>${t('ios_step1')}</li><li>${t('ios_step2')}</li><li>${t('ios_step3')}</li></ol>`
      : `<ol class="install-steps"><li>${t('android_step1')}</li><li>${t('android_step2')}</li><li>${t('android_step3')}</li></ol>`}
    <p class="hint">${t('install_note')}</p></div>`);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-install]')) installApp(); });
// ---------- cover up an ID before it leaves the phone ----------
// People draw black blocks over everything except their name and date of birth (photo optional).
// Only the covered picture is uploaded; the original never leaves the device.
function coverEditor(blob) {
  return new Promise((resolve) => {
    const img = new Image(), url = URL.createObjectURL(blob);
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const x = c.getContext('2d');
      const boxes = []; const draw = () => { x.drawImage(img, 0, 0); x.fillStyle = '#000'; for (const b of boxes) x.fillRect(b.x, b.y, b.w, b.h); };
      const sh = openSheet(`<h3>${t('cover_title')}</h3><div class="body"><p class="small" style="margin-top:0">${t('cover_text')}</p>
        <ul class="cover-list small"><li>✅ ${t('cover_keep')}</li><li>⬛ ${t('cover_hide')}</li></ul>
        <div class="row" style="gap:8px;margin-bottom:10px"><button class="btn sm" id="cvu" type="button">${t('cover_undo')}</button><span class="grow"></span><button class="btn sm" id="cvn" type="button">${t('cover_none')}</button><button class="btn sm primary" id="cvd" type="button">${t('cover_done')}</button></div><div class="cover-wrap"></div><p class="small muted" id="cvhint" style="margin:8px 0 0"></p></div>`);
      const wrap = sh.querySelector('.cover-wrap'); wrap.appendChild(c); c.className = 'cover-canvas'; draw();
      const fit = () => { const maxW = wrap.clientWidth || 340, maxH = window.innerHeight * 0.48, k = Math.min(maxW / c.width, maxH / c.height); c.style.width = Math.round(c.width * k) + 'px'; c.style.height = Math.round(c.height * k) + 'px'; };
      requestAnimationFrame(fit);
      let start = null; const pt = (e) => { const r = c.getBoundingClientRect(), p = e.touches ? e.touches[0] : e; return { x: ((p.clientX - r.left) / r.width) * c.width, y: ((p.clientY - r.top) / r.height) * c.height }; };
      const down = (e) => { e.preventDefault(); start = pt(e); boxes.push({ x: start.x, y: start.y, w: 0, h: 0 }); };
      const move = (e) => { if (!start) return; e.preventDefault(); const p = pt(e), b = boxes[boxes.length - 1]; b.x = Math.min(start.x, p.x); b.y = Math.min(start.y, p.y); b.w = Math.abs(p.x - start.x); b.h = Math.abs(p.y - start.y); draw(); };
      const up = () => { if (start && boxes.length && boxes[boxes.length - 1].w * boxes[boxes.length - 1].h < 40) boxes.pop(); start = null; draw(); };
      c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: false });
      const finish = (ok) => { window.removeEventListener('pointerup', up); URL.revokeObjectURL(url); closeSheet(); if (!ok) return resolve(null); draw(); c.toBlob((b) => resolve(b), 'image/jpeg', 0.9); };
      sh.querySelector('#cvu').onclick = () => { boxes.pop(); draw(); };
      sh.querySelector('#cvn').onclick = () => finish(true); // e.g. a handwritten note: nothing to cover
      let warned = false;
      sh.querySelector('#cvd').onclick = () => { if (!boxes.length && !warned) { warned = true; sh.querySelector('#cvhint').textContent = t('cover_sure') + ' ' + t('cover_tap_again'); return; } finish(true); };
    };
    img.onerror = () => resolve(null); img.src = url;
  });
}
// A strongly pixelated copy: this is the only version of a document the owner may see when numbers were left visible.
async function pixelate(blob) {
  const bmp = await createImageBitmap(blob); const w = 36, h = Math.max(1, Math.round((bmp.height / bmp.width) * 36));
  const small = document.createElement('canvas'); small.width = w; small.height = h; small.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const big = document.createElement('canvas'); big.width = 720; big.height = Math.round((h / w) * 720); const g = big.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, big.width, big.height);
  return new Promise((res) => big.toBlob(res, 'image/jpeg', 0.8));
}
// ---------- several accounts (max 4 per device) ----------
async function accountsSheet() {
  let d; try { d = await api('/api/accounts'); } catch (err) { return toast(errText(err)); }
  const row = (u) => `<button class="acc-row ${u.current ? 'on' : ''}" ${u.current ? '' : `data-switch="${u.id}"`}><img class="av" src="${esc(u.avatar || '/icon.svg')}" alt=""><span class="grow">${nameTag(u)}<small>${esc(u.displayName || '')}</small></span>${u.unread && !u.current ? `<span class="acc-dot">${u.unread > 99 ? '99+' : u.unread}</span>` : ''}${u.current ? ic('i-check') : ''}</button>`;
  const full = d.accounts.length >= d.max;
  const b = openSheet(`<h3>${t('acc_switch')}</h3><div class="body">${d.accounts.map(row).join('')}
    <button class="acc-row add" id="accadd" ${full ? 'disabled' : ''}><span class="av plus">+</span><span class="grow">${t('acc_add')}<small>${full ? t('acc_full', { n: d.max }) : t('acc_add_sub', { n: d.accounts.length, max: d.max })}</small></span></button></div>`);
  b.onclick = async (e) => {
    const sw = e.target.closest('[data-switch]');
    if (sw) { try { await api('/api/accounts/switch', { method: 'POST', body: { userId: Number(sw.dataset.switch) } }); closeSheet(); await refreshMe(); syncConsent?.(); toast(t('acc_switched', { u: S.me.username })); go('/'); render(); } catch (err) { toast(errText(err)); } }
    if (e.target.closest('#accadd') && !full) { closeSheet(); go('/login?add=1'); }
  };
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-accounts]')) { e.preventDefault(); accountsSheet(); } });
// Hold your profile picture in the menu bar to switch accounts (like Instagram).
{ let timer = null, fired = false;
  document.addEventListener('pointerdown', (e) => { const a = e.target.closest('[data-longpress-acc]'); if (!a) return; fired = false; timer = setTimeout(() => { fired = true; accountsSheet(); }, 550); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) document.addEventListener(ev, () => clearTimeout(timer), true);
  document.addEventListener('click', (e) => { if (fired && e.target.closest('[data-longpress-acc]')) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-longpress-acc]')) e.preventDefault(); }); }
const CAT_EMOJI = { music: '🎵', sport: '⚽', gaming: '🎮', travel: '✈️', food: '🍕', animals: '🐶', nature: '🌲', fashion: '👟', beauty: '💄', art: '🎨', photography: '📷', film: '🎬', tech: '💻', cars: '🏎️', humor: '😂', school: '📚', dance: '💃', diy: '🛠️', science: '🔭', europe: '🇪🇺' };
// ---------- taste signals (opening posts, visiting profiles, sharing, sound on) ----------
const evq = []; let evT = null;
function track(kind, data) { evq.push({ kind, ...data }); clearTimeout(evT); evT = setTimeout(() => { const events = evq.splice(0); if (events.length && S.me) api('/api/events', { method: 'POST', body: { events } }).catch(() => {}); }, 2000); }
addEventListener('hashchange', () => { const h = location.hash; let m; if ((m = h.match(/^#\/p\/(\d+)/))) track('open', { postId: Number(m[1]) }); });
// ---------- @mentions and #hashtags while typing (captions, comments, messages, story replies, bio) ----------
{ let tm = null; const FIELDS = '#cap, #ctext, #mt, #mvr, #bio';
  const close = (el) => el?.closest('form, .field, .pad, .body')?.querySelector('.tag-sugg')?.remove();
  document.addEventListener('input', (e) => {
    const ta = e.target; if (!ta.matches?.(FIELDS)) return;
    clearTimeout(tm);
    const upto = ta.value.slice(0, ta.selectionStart ?? ta.value.length);
    const m = upto.match(/(^|[\s(])([@#])([\p{L}\p{N}_.]{1,30})$/u);
    const host = ta.closest('form') || ta;
    let box = host.parentElement.querySelector(':scope > .tag-sugg');
    if (!m) { box?.remove(); return; }
    const [, , kind, q] = m;
    tm = setTimeout(async () => {
      let items = [];
      if (kind === '@') { const r = await api('/api/tag-search?q=' + encodeURIComponent(q)).catch(() => ({ users: [] })); items = r.users.filter((u) => u.canTag !== false).slice(0, 6).map((u) => ({ v: '@' + u.username, html: `${av(u, 26)}<span><b>${esc(u.displayName || u.username)}</b> <small>@${esc(u.username)}</small></span>` })); }
      else { const r = await api('/api/tags/search?q=' + encodeURIComponent(q)).catch(() => ({ tags: [] })); items = r.tags.slice(0, 8).map((x) => ({ v: '#' + x.tag, html: `<span><b>#${esc(x.tag)}</b> <small>${nf(x.count)}</small></span>` })); }
      if (!items.length) { box?.remove(); return; }
      if (!box) { box = document.createElement('div'); box.className = 'tag-sugg' + (host.tagName === 'FORM' ? ' above' : ''); host.before(box); }
      box.innerHTML = items.map((x, k) => `<button type="button" class="sugg-i" data-k="${k}">${x.html}</button>`).join('');
      box.onmousedown = (ev) => ev.preventDefault(); // keep the keyboard open
      box.onclick = (ev) => {
        const b = ev.target.closest('[data-k]'); if (!b) return;
        const pos = ta.selectionStart ?? ta.value.length, val = items[Number(b.dataset.k)].v;
        const before = ta.value.slice(0, pos).replace(/[@#][\p{L}\p{N}_.]*$/u, val + ' ');
        ta.value = before + ta.value.slice(pos); ta.focus(); try { ta.selectionStart = ta.selectionEnd = before.length; } catch {}
        box.remove();
      };
    }, 180);
  });
  document.addEventListener('focusout', (e) => { if (e.target.matches?.(FIELDS)) setTimeout(() => { const h = e.target.closest('form') || e.target; h.parentElement?.querySelector(':scope > .tag-sugg')?.remove(); }, 250); });
}
// ---------- phone notifications ----------
// Notifications are on by default: right after the first tap in the app we ask the browser once (it requires a tap).
addEventListener('pointerup', () => { setTimeout(() => { if (S.me && pushSupported() && Notification.permission === 'default' && !LS.get('kring-push-asked', 0) && !document.querySelector('.sheet')) { LS.set('kring-push-asked', 1); enablePush(); } }, 400); }, { once: true });
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function enablePush(quiet = false) {
  if (!pushSupported()) { toast(isIOS() && !isStandalone() ? t('push_ios_install') : t('push_unsupported')); return false; }
  const perm = await Notification.requestPermission(); if (perm !== 'granted') { toast(t('push_denied')); return false; }
  try {
    const reg = await navigator.serviceWorker.ready; const { key } = await api('/api/push/key');
    const pad = '='.repeat((4 - (key.length % 4)) % 4); const raw = Uint8Array.from(atob((key + pad).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }));
    await api('/api/push/subscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); LS.set('kring-push', 1); if (!quiet) toast(t('push_on')); return true;
  } catch { toast(t('push_unsupported')); return false; }
}
async function disablePush() { try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) { await api('/api/push/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); } } catch {} LS.set('kring-push', 0); }
// A friendly card on Home: install the app and switch on notifications (can be closed for a few days).
function appNudge() {
  const mobile = /Android|iPhone|iPad/.test(navigator.userAgent), until = LS.get('kring-nudge-until', 0);
  if (Date.now() < until) return '';
  const needInstall = mobile && !isStandalone(), needPush = pushSupported() && Notification.permission === 'default';
  if (!needInstall && !needPush) return '';
  return `<div class="nudge" id="nudge"><svg class="nudge-logo"><use href="#logo"/></svg><div class="grow"><b>${t(needInstall ? 'nudge_install_title' : 'nudge_push_title')}</b><small>${t(needInstall ? 'nudge_install_text' : 'nudge_push_text')}</small></div>
    <div class="nudge-btns">${needInstall ? `<button class="btn sm primary" data-install>${t('install')}</button>` : `<button class="btn sm primary" id="nudgepush">${t('push_enable')}</button>`}<button class="ib" id="nudgex" aria-label="${t('close')}">${ic('i-close')}</button></div></div>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('#nudgex')) { LS.set('kring-nudge-until', Date.now() + 3 * 864e5); $('#nudge')?.remove(); }
  if (e.target.closest('#nudgepush')) { if (await enablePush()) $('#nudge')?.remove(); }
});
const langPicker = () => `<div class="lang-pick"><select id="lp" aria-label="${t('language')}">${Object.entries(LANG_NAMES).map(([k, n]) => `<option value="${k}" ${S.lang === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
function bindLangPicker() { $('#lp').onchange = (e) => { setLang(e.target.value); LS.set('kring-lang-local', true); render(); }; }
function authView(mode, adding = false) {
  const addBar = adding ? `<button class="btn sm add-back" id="addback" type="button">${ic('i-back')} ${t('cancel')}</button><p class="banner small" style="margin:0 0 12px">${t('acc_adding')}</p>` : '';
  if (adding) setTimeout(() => { $('#addback') && ($('#addback').onclick = () => { go('/'); render(); }); const sw = (id, to) => { const b = $(id); if (b) b.onclick = () => go(to + '?add=1'); }; sw('#tosu', '/signup'); sw('#toli', '/login'); }, 0);
  if (mode === 'login') {
    $('#app').innerHTML = `<div class="auth">${heroHTML()}<div class="auth-box">${addBar}<div class="brand"><svg><use href="#logo"/></svg><b>kring</b><p>${t('tagline')}</p></div>
      <form id="lf"><label class="field"><span>${t('login_id')}</span><input class="input" id="li" autocomplete="username" autocapitalize="off" required></label>
      <label class="field"><span>${t('password')}</span><input class="input" type="password" id="lpw" autocomplete="current-password" required></label>
      <div class="err" id="err"></div><button class="btn primary block">${t('login')}</button></form>
      <div class="or-line"><span>${t('or')}</span></div>
      <button class="btn block mastodon" id="mast" type="button">${ic('i-mastodon')}${t('login_mastodon')}</button>
      ${S.config?.discord ? `<a class="btn block discord" href="/api/auth/discord/start" style="margin-top:8px">${ic('i-discord')}${t('login_discord')}</a>` : ''}
      <p class="alt">${t('no_account')} <button id="tosu">${t('signup')}</button></p>
      <p class="center small"><button class="linkbtn" id="forgot" type="button">${t('forgot_pw')}</button></p>${installBtn('btn block')}${langPicker()}</div></div>`;
    $('#tosu').onclick = () => go('/signup');
    $('#forgot').onclick = () => {
      const b = openSheet(`<h3>${t('forgot_pw')}</h3><div class="body">${S.config?.mail ? `<p class="small muted center" style="margin-top:0">${t('forgot_text')}</p>
        <label class="field"><span>${t('login_id')}</span><input class="input" id="fgl" autocapitalize="off" value="${esc($('#li').value)}"></label><div class="err" id="fge"></div><button class="btn primary block" id="fgs">${t('forgot_send')}</button>` : `<p class="small center" style="margin-top:0">${t('forgot_hint')}</p>`}</div>`);
      const btn = b.querySelector('#fgs'); if (!btn) return;
      btn.onclick = async () => { try { await api('/api/forgot', { method: 'POST', body: { login: b.querySelector('#fgl').value } }); b.querySelector('.body').innerHTML = `<p class="center">✉️</p><p class="center">${t('forgot_sent')}</p>`; } catch (err) { b.querySelector('#fge').textContent = errText(err); } };
    };
    if (S.query.get('err') === 'mastodon') setTimeout(() => toast(t('mastodon_failed')), 300);
    if (['discord', 'discord_off', 'max_accounts'].includes(S.query.get('err'))) setTimeout(() => toast(t(S.query.get('err') === 'max_accounts' ? 'err_max_accounts' : 'discord_' + (S.query.get('err') === 'discord_off' ? 'off' : 'failed'))), 300);
    $('#mast').onclick = () => {
      const b = openSheet(`<h3>${t('login_mastodon')}</h3><div class="body"><p class="muted small center" style="margin-top:0">${t('mastodon_intro')}</p>
        <label class="field"><span>${t('mastodon_server')}</span><input class="input" id="mi" value="mastodon.social" autocapitalize="off" autocomplete="off"></label>
        <div class="row wrap" style="gap:6px;margin-bottom:14px">${['mastodon.social', 'mastodon.nl', 'mastodon.online', 'mstdn.social'].map((x) => `<button class="chip" data-inst="${x}" type="button">${x}</button>`).join('')}</div>
        <div class="err" id="merr"></div><button class="btn primary block" id="mgo">${t('continue')}</button></div>`);
      b.onclick = (e) => { const c = e.target.closest('[data-inst]'); if (c) $('#mi').value = c.dataset.inst; };
      b.querySelector('#mgo').onclick = async () => { try { const r = await api('/api/auth/mastodon/start', { method: 'POST', body: { instance: $('#mi').value } }); location.href = r.url; } catch (err) { $('#merr').textContent = errText(err); } };
    };
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/api/login', { method: 'POST', body: { login: $('#li').value, password: $('#lpw').value, code: $('#l2fa')?.value } }); await refreshMe(); syncConsent(); go('/'); render(); }
      catch (err) { if (err.code === 'needs_2fa' && !$('#l2fa')) { $('#lpw').closest('.field').insertAdjacentHTML('afterend', `<label class="field"><span>${t('twofa_code')}</span><input class="input" id="l2fa" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="123456" autofocus></label>`); $('#l2fa').focus(); $('#err').textContent = t('twofa_needed'); } else $('#err').textContent = errText(err); }
    };
  } else {
    const max = new Date(); max.setFullYear(max.getFullYear() - (S.config?.minAge || 16));
    $('#app').innerHTML = `<div class="auth">${heroHTML()}<div class="auth-box">${addBar}<div class="brand"><svg><use href="#logo"/></svg><b>kring</b><p>${t('signup_sub')}</p></div>${LS.get('kring-invite', '') ? `<p class="banner small center">${t('invited_by', { u: esc(LS.get('kring-invite', '')) })}</p>` : ''}
      <form id="sf">
        <label class="field"><span>${t('email')}</span><input class="input" type="email" id="se" autocomplete="email" required></label>
        <label class="field"><span>${t('display_name')}</span><input class="input" id="sd" maxlength="50" autocomplete="name"></label>
        <label class="field"><span>${t('username')}</span><input class="input" id="su" maxlength="30" autocapitalize="off" autocomplete="username" pattern="[a-zA-Z0-9._]{3,30}" required></label>
        <p class="hint">${t('username_hint')}</p>
        <label class="field"><span>${t('password')}</span><input class="input" type="password" id="sp" minlength="8" autocomplete="new-password" required></label>
        <label class="field"><span>${t('birthday')}</span><input class="input" type="date" id="sb" max="${max.toISOString().slice(0, 10)}" required></label>
        <p class="hint">${t('birthday_hint', { n: S.config?.minAge || 16 })}</p>
        <label class="field"><span>${t('country')}</span><select class="input" id="sc"><option value="">—</option>${countryOptions(guessCountry())}</select></label>
        <details class="recovery-box"><summary>${ic('i-shield')} ${t('recovery_title')} <small class="muted">(${t('recommended')})</small></summary>
          <p class="hint">${t('recovery_tip')}</p>
          <label class="field"><span>${t('recovery_email')}</span><input class="input" type="email" id="sre" placeholder="naam@proton.me" autocomplete="off"></label>
          <label class="field"><span>${t('phone')}</span><input class="input" type="tel" id="sph" placeholder="+31 6 12345678" autocomplete="tel"></label></details>
        ${hostingNote()}
        <label class="row" style="align-items:flex-start;margin:6px 0 14px;gap:10px"><input type="checkbox" id="st" required style="width:20px;height:20px;margin-top:2px;accent-color:var(--brand)"><span class="small">${t('accept_terms_html').replace('{rules}', `<a href="#/legal/rules" style="color:var(--blue)">${t('community_rules')}</a>`).replace('{terms}', `<a href="#/legal/terms" style="color:var(--blue)">${t('terms')}</a>`).replace('{privacy}', `<a href="#/legal/privacy" style="color:var(--blue)">${t('privacy_policy')}</a>`)}</span></label>
        <div class="pow" id="pow"><i></i><span>${t('bot_check_running')}</span></div>
        <div class="err" id="err"></div><button class="btn primary block" id="sgo">${t('signup')}</button></form>
      <p class="alt">${t('have_account')} <button id="toli">${t('login')}</button></p>${installBtn('btn block')}${langPicker()}</div></div>`;
    $('#toli').onclick = () => go('/login');
    const powP = solvePow().then((p) => { $('#pow')?.classList.add('done'); const s = $('#pow span'); if (s) s.textContent = t('bot_check_done'); return p; });
    $('#sf').onsubmit = async (e) => {
      e.preventDefault(); $('#sgo').disabled = true; $('#err').textContent = '';
      try {
        const pow = await powP;
        const consent = LS.get('kring-consent', null);
        await api('/api/signup', { method: 'POST', body: { invite: LS.get('kring-invite', '') || undefined, email: $('#se').value, displayName: $('#sd').value, username: $('#su').value, password: $('#sp').value, birthdate: $('#sb').value, country: $('#sc').value, lang: S.lang, acceptTerms: $('#st').checked, pow, consent: consent || {}, recoveryEmail: $('#sre').value, phone: $('#sph').value } });
        await refreshMe(); LS.set('kring-invite', ''); LS.set('kring-nudge-until', 0); go('/'); render(); toast(t('welcome_toast'));
      } catch (err) { $('#err').textContent = errText(err); $('#sgo').disabled = false; if (err.code === 'bot_check') location.reload(); }
    };
  }
  bindLangPicker();
}
async function mastodonFinish(token) {
  let p; try { p = await api('/api/auth/mastodon/pending/' + encodeURIComponent(token)); } catch { go('/login'); return render(); }
  const max = new Date(); max.setFullYear(max.getFullYear() - (S.config?.minAge || 16));
  $('#app').innerHTML = `<div class="auth"><div class="auth-box"><div class="brand"><svg><use href="#logo"/></svg><b>kring</b><p>${t('mastodon_almost', { acct: esc(p.acct) })}</p></div>
    <form id="mf"><label class="field"><span>${t('display_name')}</span><input class="input" id="md" maxlength="50" value="${esc(p.name || '')}"></label>
    <label class="field"><span>${t('username')}</span><input class="input" id="mu" maxlength="30" value="${esc(p.suggest || '')}" autocapitalize="off" required></label>
    <label class="field"><span>${t('birthday')}</span><input class="input" type="date" id="mb" max="${max.toISOString().slice(0, 10)}" required></label>
    <p class="hint">${t('birthday_hint', { n: S.config?.minAge || 16 })}</p>
    <label class="field"><span>${t('country')}</span><select class="input" id="mc"><option value="">—</option>${countryOptions(guessCountry())}</select></label>
    <label class="row" style="align-items:flex-start;margin:6px 0 14px;gap:10px"><input type="checkbox" id="mt" required style="width:20px;height:20px;margin-top:2px;accent-color:var(--brand)"><span class="small">${t('accept_terms_html').replace('{rules}', t('community_rules')).replace('{terms}', t('terms')).replace('{privacy}', t('privacy_policy'))}</span></label>
    <div class="err" id="err"></div><button class="btn primary block">${t('signup')}</button></form></div></div>`;
  $('#mf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/auth/mastodon/finish', { method: 'POST', body: { t: token, displayName: $('#md').value, username: $('#mu').value, birthdate: $('#mb').value, country: $('#mc').value, lang: S.lang, acceptTerms: $('#mt').checked } }); await refreshMe(); go('/'); render(); toast(t('welcome_toast')); }
    catch (err) { $('#err').textContent = errText(err); }
  };
}
// "Where is my data?" – shown at sign-up and in Settings.
function hostingNote(full = false) {
  const h = S.config?.hosting; if (!h) return '';
  const pct = Math.min(100, Math.round((h.users / h.goal) * 100));
  return `<div class="eu-note"><div class="row" style="gap:8px"><span class="eu-flag">🇪🇺</span><b>${t('hosting_title')}</b></div>
    <p>${t('hosting_text')}</p>
    <div class="eu-bar"><i style="width:${pct}%"></i></div>
    <p class="small muted" style="margin:4px 0 0">${t('hosting_progress', { n: Math.min(h.users, h.goal), goal: h.goal })}</p>
    ${full ? `<p class="small">${t('hosting_more')}</p>` : `<a class="small" href="#/legal/privacy" style="color:var(--blue)">${t('hosting_link')}</a>`}</div>`;
}
function guessCountry() {
  try { const r = new Intl.Locale(navigator.language).maximize().region; return r ? r.toLowerCase() : ''; } catch { return ''; }
}
function confirmView(token) {
  $('#app').innerHTML = `<div class="auth"><div class="auth-box"><div class="brand"><svg><use href="#logo"/></svg><b>kring</b></div><p class="center" id="cfm">…</p><a class="btn primary block" href="#/">${t('continue')}</a></div></div>`;
  api('/api/confirm-email', { method: 'POST', body: { token } }).then(async () => { $('#cfm').textContent = '✓ ' + t('email_confirmed'); if (S.me) await refreshMe(); }).catch(() => { $('#cfm').textContent = t('err_reset_invalid'); });
}
function resetView(token) {
  $('#app').innerHTML = `<div class="auth"><div class="auth-box"><div class="brand"><svg><use href="#logo"/></svg><b>${t('new_password')}</b></div>
    <label class="field"><span>${t('new_password')}</span><input class="input" type="password" id="np" minlength="8" autocomplete="new-password"></label><div class="err" id="err"></div><button class="btn primary block" id="go">${t('save_btn')}</button></div></div>`;
  $('#go').onclick = async () => { try { await api('/api/reset', { method: 'POST', body: { token, password: $('#np').value } }); await refreshMe(); go('/'); render(); } catch (e) { $('#err').textContent = errText(e); } };
}
// Proof-of-work bot check in a Web Worker (tiny SHA-256, no third party).
function solvePow() {
  return api('/api/challenge').then((c) => new Promise((resolve) => {
    const src = `self.onmessage=function(e){var s=e.data.salt;var K=[1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298];
function sha(str){var b=[];for(var i=0;i<str.length;i++)b.push(str.charCodeAt(i)&255);var l=b.length*8;b.push(128);while(b.length%64!==56)b.push(0);for(i=7;i>=0;i--)b.push(i>3?0:(l>>>(i*8))&255);var H=[1779033703,3144134277,1013904242,2773480762,1359893119,2600822924,528734635,1541459225],W=new Array(64);
for(var o=0;o<b.length;o+=64){for(i=0;i<16;i++)W[i]=(b[o+i*4]<<24)|(b[o+i*4+1]<<16)|(b[o+i*4+2]<<8)|b[o+i*4+3];for(i=16;i<64;i++){var x=W[i-15],y=W[i-2];var s0=((x>>>7)|(x<<25))^((x>>>18)|(x<<14))^(x>>>3);var s1=((y>>>17)|(y<<15))^((y>>>19)|(y<<13))^(y>>>10);W[i]=(W[i-16]+s0+W[i-7]+s1)|0;}
var a=H[0],c=H[1],d=H[2],e2=H[3],f=H[4],g=H[5],h=H[6],k=H[7];for(i=0;i<64;i++){var S1=((f>>>6)|(f<<26))^((f>>>11)|(f<<21))^((f>>>25)|(f<<7));var ch=(f&g)^(~f&h);var t1=(k+S1+ch+K[i]+W[i])|0;var S0=((a>>>2)|(a<<30))^((a>>>13)|(a<<19))^((a>>>22)|(a<<10));var mj=(a&c)^(a&d)^(c&d);var t2=(S0+mj)|0;k=h;h=g;g=f;f=(e2+t1)|0;e2=d;d=c;c=a;a=(t1+t2)|0;}
H[0]=(H[0]+a)|0;H[1]=(H[1]+c)|0;H[2]=(H[2]+d)|0;H[3]=(H[3]+e2)|0;H[4]=(H[4]+f)|0;H[5]=(H[5]+g)|0;H[6]=(H[6]+h)|0;H[7]=(H[7]+k)|0;}return H[0];}
for(var n=0;;n++){var h0=sha(s+':'+n);if((h0>>>14)===0){postMessage(n);return;}}};`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = (e) => { w.terminate(); resolve({ ...c, nonce: e.data }); };
    w.postMessage({ salt: c.salt });
  }));
}

// ---------------------------------------------------------------- cookies
function cookieBanner() {
  if (LS.get('kring-consent', null)) return;
  const el = $('#cookie');
  el.innerHTML = `<h4>🍪 ${t('cookie_title')}</h4><p>${t('cookie_text')}</p>
    <div class="row"><button class="btn" id="ck-n">${t('cookie_necessary')}</button><button class="btn primary" id="ck-a">${t('cookie_all')}</button></div>
    <button class="btn block" style="margin-top:8px;background:transparent" id="ck-c">${t('cookie_choose')}</button>`;
  el.hidden = false;
  const save = (c) => { LS.set('kring-consent', { ...c, at: Date.now() }); el.hidden = true; syncConsent(); };
  $('#ck-n').onclick = () => save({ analytics: false, ads: false });
  $('#ck-a').onclick = () => save({ analytics: true, ads: true });
  $('#ck-c').onclick = () => { el.hidden = true; cookieSheet(); };
}
function cookieSheet() {
  const c = LS.get('kring-consent', null) || S.me?.consent || { analytics: false, ads: false };
  const minor = S.me && !S.me.adult;
  const b = openSheet(`<h3>${t('cookie_settings')}</h3><div class="body"><p class="muted small" style="margin-top:0">${t('cookie_intro')}</p></div>
    <label class="opt-row"><span class="grow"><b>${t('cookie_nec_title')}</b><small>${t('cookie_nec_text')}</small></span><span class="switch"><input type="checkbox" checked disabled><i></i></span></label>
    <label class="opt-row"><span class="grow"><b>${t('cookie_an_title')}</b><small>${t('cookie_an_text')}</small></span><span class="switch"><input type="checkbox" id="c-an" ${c.analytics ? 'checked' : ''}><i></i></span></label>
    <label class="opt-row"><span class="grow"><b>${t('cookie_ad_title')}</b><small>${minor ? t('cookie_ad_minor') : t('cookie_ad_text')}</small></span><span class="switch"><input type="checkbox" id="c-ad" ${c.ads && !minor ? 'checked' : ''} ${minor ? 'disabled' : ''}><i></i></span></label>
    <div class="pad"><button class="btn primary block" id="c-s">${t('save_btn')}</button><p class="center small"><a href="#/legal/privacy" style="color:var(--blue)">${t('privacy_policy')}</a></p></div>`, { onClose: () => { if (!LS.get('kring-consent', null)) cookieBanner(); } });
  b.querySelector('#c-s').onclick = () => { LS.set('kring-consent', { analytics: $('#c-an').checked, ads: $('#c-ad').checked, at: Date.now() }); $('#cookie').hidden = true; S.sheetClose = null; closeSheet(); syncConsent(); toast(t('saved_settings')); };
}
async function syncConsent() {
  const c = LS.get('kring-consent', null);
  if (!S.me || !c) return;
  if (S.me.consent && S.me.consent.analytics === !!c.analytics && S.me.consent.ads === !!c.ads) return;
  try { await api('/api/me/consent', { method: 'POST', body: { analytics: !!c.analytics, ads: !!c.ads } }); S.me.consent = { analytics: !!c.analytics, ads: !!c.ads && S.me.adult }; } catch {}
}

// ---------------------------------------------------------------- boot
(async function boot() {
  applyTheme(); setLang(pickLang());
  try { S.config = await api('/api/config'); S.countries = S.config.countries; } catch { S.config = { minAge: 16 }; }
  // Invite link: kring…/i/<username> → remember who invited, then show sign-up.
  const inv = location.pathname.match(/^\/i\/([a-z0-9._]{3,30})\/?$/i);
  if (inv) { LS.set('kring-invite', inv[1].toLowerCase()); history.replaceState(null, '', '/#/signup'); }
  await refreshMe();
  // Notifications allowed before: make sure this account on this device is subscribed (on by default, unless switched off).
  if (S.me && pushSupported() && Notification.permission === 'granted' && LS.get('kring-push', 1) !== 0) enablePush(true).catch(() => {});
  // Opened from a notification of another account on this phone: switch to that account first.
  const asId = Number(new URLSearchParams(location.search).get('as'));
  if (asId) { history.replaceState(null, '', '/' + location.hash); if (S.me && S.me.id !== asId) { try { await api('/api/accounts/switch', { method: 'POST', body: { userId: asId } }); await refreshMe(); } catch {} } }
  if (S.me) syncConsent();
  await render();
  cookieBanner();
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
      // Look for a new version whenever the app comes back to the screen.
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // A new version took over: reload once so the newest app shows (not while typing).
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadController || reloaded) return; const busy = document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName); if (busy) return; reloaded = true; location.reload(); });
  }
})();
})();
