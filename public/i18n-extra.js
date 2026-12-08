/* Texts for Kring on Cloudflare: data location, account recovery, uploads in the browser. */
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    hosting_title: 'Where is my data?',
    hosting_sub: 'Stored only in the EU',
    hosting_text: 'All Kring data is stored in the European Union – nothing is stored in America. For now Kring runs on Cloudflare (an American company) using EU-only storage. From 100 users, Kring moves to 100% European hosting.',
    hosting_progress: '{n} of {goal} users until Kring is 100% European',
    hosting_more: 'Your photos, videos, messages and account details are kept in Cloudflare’s EU jurisdiction storage and are never stored on servers in the US. Your browser only connects to the nearest Cloudflare server to load the app. AI checks use Mistral models through Cloudflare Workers AI; nothing is kept or used for training.',
    hosting_link: 'Read more in the privacy policy',
    recovery_title: 'Account recovery', recommended: 'recommended',
    recovery_tip: 'Tip: add a backup e-mail and a phone number, so you can always get back into your account. We recommend a Proton Mail address (secure e-mail from Switzerland).',
    recovery_email: 'Backup e-mail', recovery_email_hint: 'For example name@proton.me. Only used to prove the account is yours.',
    phone: 'Phone number (optional)', phone_hint: 'With country code, like +31 6 12345678. Never shown to others.',
    recovery_set: 'Set up', recovery_missing: 'Not set up yet – recommended',
    err_bad_recovery_email: 'That backup e-mail doesn’t look right.', err_bad_phone: 'That phone number doesn’t look right. Use the country code, like +31 6 12345678.',
    err_bad_video: 'This video can’t be played in the browser. Try an MP4 video (on iPhone: Settings > Camera > Formats > Most Compatible).',
    err_video_too_long: 'Spins can be up to 90 seconds. Trim your video and try again.',
    err_file_too_big: 'That video is too big (max 60 MB). Try a shorter one.',
    make_recap: 'Play recap',
  });
  Object.assign(I.nl, {
    hosting_title: 'Waar staat mijn data?',
    hosting_sub: 'Alleen opgeslagen in de EU',
    hosting_text: 'Alle gegevens van Kring worden opgeslagen in de Europese Unie – er staat niets in Amerika. Kring draait voorlopig op Cloudflare (een Amerikaans bedrijf), met opslag die alleen in de EU staat. Vanaf 100 gebruikers verhuist Kring naar 100% Europese hosting.',
    hosting_progress: '{n} van {goal} gebruikers – daarna is Kring 100% Europees',
    hosting_more: 'Je foto’s, video’s, berichten en accountgegevens staan in Cloudflare-opslag met EU-jurisdictie en worden nooit op servers in de VS bewaard. Je browser maakt alleen verbinding met de dichtstbijzijnde Cloudflare-server om de app te laden. De AI-controle gebruikt Mistral-modellen via Cloudflare Workers AI; daarbij wordt niets bewaard of gebruikt om AI te trainen.',
    hosting_link: 'Lees meer in de privacyverklaring',
    recovery_title: 'Account herstellen', recommended: 'aanbevolen',
    recovery_tip: 'Tip: voeg een herstel-e-mail en een telefoonnummer toe, zodat je altijd weer in je account kunt. We raden een Proton Mail-adres aan (veilige e-mail uit Zwitserland).',
    recovery_email: 'Herstel-e-mail', recovery_email_hint: 'Bijvoorbeeld naam@proton.me. Wordt alleen gebruikt om te bewijzen dat het account van jou is.',
    phone: 'Telefoonnummer (optioneel)', phone_hint: 'Met landcode, zoals +31 6 12345678. Nooit zichtbaar voor anderen.',
    recovery_set: 'Ingesteld', recovery_missing: 'Nog niet ingesteld – aanbevolen',
    err_bad_recovery_email: 'Dat herstel-e-mailadres klopt niet.', err_bad_phone: 'Dat telefoonnummer klopt niet. Gebruik de landcode, zoals +31 6 12345678.',
    err_bad_video: 'Deze video kan niet in de browser afgespeeld worden. Probeer een MP4-video (op iPhone: Instellingen > Camera > Formaten > Meest compatibel).',
    err_video_too_long: 'Spins mogen maximaal 90 seconden zijn. Knip je video korter en probeer opnieuw.',
    err_file_too_big: 'Die video is te groot (max. 60 MB). Probeer een kortere.',
    make_recap: 'Recap afspelen',
  });
})();
