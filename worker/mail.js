// E-mail through Brevo (Brevo SAS, Paris – servers in the EU). Only works once the owner has added
// the BREVO_API_KEY secret and MAIL_FROM (a sender address verified in Brevo) in Cloudflare.
// Without them Kring keeps working: password resets then go through a moderator, like before.
export const mailReady = (env) => !!(env.BREVO_API_KEY && env.MAIL_FROM);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout(title, lines, button) {
  return `<!doctype html><html><body style="margin:0;background:#f6f6f8;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#101014">
<div style="max-width:480px;margin:0 auto;padding:28px 20px"><div style="font-size:26px;font-weight:800;color:#ff3d5a;margin-bottom:18px">kring</div>
<div style="background:#fff;border-radius:16px;padding:24px"><h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
${lines.map((l) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${esc(l)}</p>`).join('')}
${button ? `<p style="margin:20px 0 6px"><a href="${esc(button.url)}" style="display:inline-block;background:#ff3d5a;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">${esc(button.label)}</a></p>
<p style="font-size:12px;color:#8a8a96;word-break:break-all">${esc(button.url)}</p>` : ''}</div>
<p style="font-size:12px;color:#8a8a96;margin-top:16px">Kring · Europees sociaal netwerk · European social network</p></div></body></html>`;
}

export async function sendMail(env, { to, subject, title, lines, button }) {
  if (!mailReady(env) || !to) return false;
  const text = [title, '', ...lines, button ? '\n' + button.label + ': ' + button.url : ''].join('\n');
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: env.MAIL_FROM_NAME || 'Kring', email: env.MAIL_FROM }, to: [].concat(to).filter(Boolean).map((email) => ({ email })),
        subject, htmlContent: layout(title, lines, button), textContent: text, headers: { 'X-Kring': '1' } }),
      signal: AbortSignal.timeout(10000),
    });
    return r.ok;
  } catch { return false; }
}

// All texts in English and Dutch (other languages get English).
export const MAIL = {
  en: {
    reset: (u) => ({ subject: 'Reset your Kring password', title: `Hi @${u}`, lines: ['Someone asked to reset the password of your Kring account. Was that you? Use the button below. The link works for 1 hour.', 'Not you? Then you don’t need to do anything – your password stays the same.'], label: 'Choose a new password' }),
    confirm: (u) => ({ subject: 'Confirm your e-mail for Kring', title: `Welcome to Kring, @${u}!`, lines: ['Confirm your e-mail address so you can always get back into your account.'], label: 'Confirm e-mail' }),
    login: (u, dev, when) => ({ subject: 'New login on Kring', title: `New login for @${u}`, lines: [`Your account was just used to log in on: ${dev} (${when}).`, 'Was this you? Then all is fine. Not you? Change your password right away and log out all other devices in Settings → Sessions.'], label: 'Open Kring' }),
  },
  nl: {
    reset: (u) => ({ subject: 'Je Kring-wachtwoord herstellen', title: `Hoi @${u}`, lines: ['Iemand heeft gevraagd om het wachtwoord van je Kring-account te herstellen. Was jij dat? Gebruik dan de knop hieronder. De link werkt 1 uur.', 'Was jij het niet? Dan hoef je niks te doen – je wachtwoord blijft hetzelfde.'], label: 'Nieuw wachtwoord kiezen' }),
    confirm: (u) => ({ subject: 'Bevestig je e-mail voor Kring', title: `Welkom bij Kring, @${u}!`, lines: ['Bevestig je e-mailadres, dan kom je altijd weer in je account.'], label: 'E-mail bevestigen' }),
    login: (u, dev, when) => ({ subject: 'Nieuwe login op Kring', title: `Nieuwe login voor @${u}`, lines: [`Er is net ingelogd op je account op: ${dev} (${when}).`, 'Was jij dit? Dan is alles goed. Niet jij? Verander meteen je wachtwoord en log alle andere apparaten uit via Instellingen → Sessies.'], label: 'Kring openen' }),
  },
};
