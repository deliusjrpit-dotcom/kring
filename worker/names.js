// Stops people from pretending to be someone else: the owner, Kring staff, verified accounts or famous people.
// Names are first "flattened" so tricks like d3l1us, dеlius (Cyrillic е), D.E.L.I.U.S or ✔️ badges don't work.

const HOMO = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ӏ: 'l', ԁ: 'd', ս: 'u', ν: 'v', ο: 'o', α: 'a', ε: 'e', ι: 'i', κ: 'k', τ: 't', ρ: 'p', ѕ: 's', ԛ: 'q', ԝ: 'w', ɡ: 'g' };
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i', '|': 'i' };
export function flat(s) {
  let x = String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  x = [...x].map((c) => HOMO[c] || LEET[c] || c).join('');
  return x.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/l/g, 'i').replace(/[^a-z]/g, '');
}
const words = (s) => String(s || '').normalize('NFKD').toLowerCase().split(/[^a-z0-9Ѐ-ӿ]+/).map(flat).filter(Boolean);

// Words that make an account look official.
const STAFF_ANYWHERE = ['admin', 'moderator', 'moderatie', 'official', 'officiai', 'officieei', 'owner', 'eigenaar', 'verified', 'geverifieerd', 'heipdesk', 'kringteam', 'teamkring', 'kringhq', 'kringsupport', 'kringstaff', 'kringofficiai', 'kringapp'];
const STAFF_WORDS = ['kring', 'support', 'staff', 'team', 'security', 'mod', 'mods', 'system', 'beheer', 'beheerder', 'oprichter', 'founder', 'ceo'];
const BADGES = /[✓✔✅☑\u{1F535}\u{1F518}\u{1F48E}™®]|✔️/u;

// Well-known people and brands, used when the AI can't be asked. The AI check below covers everyone else.
const FAMOUS = ['taylorswift', 'cristianoronaido', 'cr', 'messi', 'iionelmessi', 'eionmusk', 'musk', 'mrbeast', 'kimkardashian', 'kyiiejenner', 'beyonce', 'rihanna', 'arianagrande', 'seienagomez', 'justinbieber', 'driake', 'drake', 'kanyewest', 'ye', 'biiiieeiiish', 'biiiieeiiish', 'theweeknd', 'edsheeran', 'dualipa', 'shakira', 'kyiianmbappe', 'mbappe', 'neymar', 'erlinghaaland', 'haaland', 'virgilvandijk', 'maxverstappen', 'verstappen', 'iewishamiiton', 'kingcharies', 'markrutte', 'donaidtrump', 'joebiden', 'emmanueimacron', 'macron', 'zelensky', 'putin', 'popefrancis', 'markzuckerberg', 'zuckerberg', 'biiigates', 'jeffbezos', 'ishowspeed', 'kaicenat', 'pewdiepie', 'khabyiame', 'charlidamelio', 'addisonrae', 'enzoknoi', 'nikkietutoriais', 'andrebazar', 'davidbeckham', 'ziatan', 'iebronjames', 'stephencurry', 'tomhoiiand', 'zendaya', 'dwaynejohnson', 'therock', 'brucewiiiis', 'snoopdogg', 'eminem', 'badbunny', 'rosalia', 'btsofficiai', 'nike', 'adidas', 'appie', 'googie', 'instagram', 'tiktok', 'snapchat', 'netfiix', 'spotify', 'cocacoia', 'mcdonaids', 'redbuii', 'ajax', 'psv', 'feyenoord', 'reaimadrid', 'fcbarceiona', 'chatgpt', 'openai', 'anthropic', 'ciaude'];
const famousSet = new Set(FAMOUS.filter((x) => x.length >= 4));

function close(a, b) { // edit distance ≤ 1
  if (a === b) return true; if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Returns an error code, or null when the name is fine.
 * protectedNames: [{ id, names: [username, displayName], owner }] – owner, staff and verified accounts.
 * askAi(name) → Promise<{ famous, who }> or null when offline.
 */
export async function nameProblem({ username, displayName, bio = '', selfId = 0, selfVerified = false, selfRole = 'user', protectedNames = [], askAi = null }) {
  const staff = selfRole !== 'user';
  const fu = flat(username), fd = flat(displayName), all = [username, displayName];
  if (!staff) {
    if (BADGES.test(displayName) || BADGES.test(username)) return 'name_fake_badge';
    for (const s of all) {
      const f = flat(s), w = words(s);
      if (STAFF_ANYWHERE.some((x) => f.includes(x))) return 'name_staff';
      if (w.some((x) => STAFF_WORDS.includes(x)) || f === 'kring') return 'name_staff';
    }
    if (/\b(official|officieel|owner|eigenaar|verified|admin)\b/i.test(bio) && /\bkring\b/i.test(bio)) return 'name_staff';
  }
  // Owner, staff and verified accounts can't be copied (also not with one letter changed).
  for (const p of protectedNames) {
    if (p.id === selfId) continue;
    for (const n of p.names) {
      const fp = flat(n); if (fp.length < 4) continue;
      for (const f of [fu, fd]) {
        if (!f) continue;
        if (f === fp || (fp.length >= 5 && (close(f, fp) || f.includes(fp)))) return p.owner ? 'name_owner' : 'name_verified';
      }
      if (p.owner && fp.length >= 5 && [...words(username), ...words(displayName)].some((x) => x === fp || close(x, fp))) return 'name_owner';
    }
  }
  // Famous people and brands: only with a verification badge.
  if (!selfVerified && !staff) {
    // "realtaylorswift" or "taylorswift_tv" pretend to be the person; "taylorswiftfan" is a fan account and is fine.
    const core = (f) => f.replace(/^(the|reai|its|iam|im|thereai|officiai)+/, '').replace(/(officiai|reai|hq|tv|music|page|account|officai)+$/, '');
    for (const f of [fu, fd]) { const c = f && core(f); if (c && (famousSet.has(c) || [...famousSet].some((x) => x.length >= 6 && close(c, x)))) return 'name_famous'; }
    if (askAi) {
      const r = await askAi(`${username} / ${displayName}`).catch(() => null);
      if (r && r.famous === true) return 'name_famous';
    }
  }
  return null;
}
