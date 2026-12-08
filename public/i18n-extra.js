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
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    repost: 'Repost', x_reposted: '{u} reposted', you_reposted: 'You reposted', reposted_toast: 'Reposted to your followers', unreposted_toast: 'Repost removed',
    tab_reposts: 'Reposts', no_reposts: 'No reposts yet', no_reposts_me: 'Tap the repost icon under a post to share it with your followers.', err_cannot_repost: 'This post can’t be reposted.',
    reply: 'Reply', replying_to: 'Replying to @{u}', author: 'Author',
    n_reply: '{u} replied to your comment: {text}', n_comment_like: '{u} liked your comment.', n_repost: '{u} reposted your post.',
    interests_title: 'Your interests', interests_sub: 'What the algorithm learned about you',
    interests_text: 'Kring learns from what you like, save, comment on, repost and watch to the end. This is what it thinks you like right now. It is only used to order your feed and For you page.',
    interests_tags: 'Topics', interests_countries: 'Countries', interests_people: 'People you interact with most',
    interests_ads_on: 'You allowed personalised ads, so ads may match these interests.', interests_ads_off: 'Ads are not based on your interests (no permission given).',
    interests_reset: 'Reset my interests', interests_reset_q: 'The algorithm forgets what it learned so far and starts fresh.', interests_reset_hint: 'Your likes, saves and comments stay; only the algorithm forgets them.',
    st_regions: 'Regions (rough location)', st_interests: 'Popular topics', st_liked_countries: 'Most liked countries',
    st_likes: 'Likes', st_comments: 'Comments', st_reposts: 'Reposts', st_commentLikes: 'Comment likes', st_watchedSpins: 'Spins watched to the end',
    st_note_geo: 'Location is only country and region from the internet connection, never GPS, and only for people who allowed statistics.',
  });
  Object.assign(I.nl, {
    repost: 'Herplaatsen', x_reposted: '{u} heeft dit herplaatst', you_reposted: 'Jij hebt dit herplaatst', reposted_toast: 'Herplaatst voor je volgers', unreposted_toast: 'Herplaatsing weggehaald',
    tab_reposts: 'Herplaatsingen', no_reposts: 'Nog geen herplaatsingen', no_reposts_me: 'Tik op het herplaats-icoon onder een post om hem met je volgers te delen.', err_cannot_repost: 'Deze post kan niet herplaatst worden.',
    reply: 'Reageren', replying_to: 'Reageren op @{u}', author: 'Maker',
    n_reply: '{u} reageerde op je reactie: {text}', n_comment_like: '{u} vindt je reactie leuk.', n_repost: '{u} heeft je post herplaatst.',
    interests_title: 'Jouw interesses', interests_sub: 'Wat het algoritme over je heeft geleerd',
    interests_text: 'Kring leert van wat je liket, bewaart, waarop je reageert, herplaatst en helemaal bekijkt. Dit denkt het algoritme nu dat je leuk vindt. Het wordt alleen gebruikt om je feed en Voor jou-pagina te ordenen.',
    interests_tags: 'Onderwerpen', interests_countries: 'Landen', interests_people: 'Mensen met wie je het meest contact hebt',
    interests_ads_on: 'Je hebt persoonlijke advertenties toegestaan, dus advertenties kunnen bij deze interesses passen.', interests_ads_off: 'Advertenties zijn niet gebaseerd op je interesses (geen toestemming).',
    interests_reset: 'Mijn interesses resetten', interests_reset_q: 'Het algoritme vergeet wat het tot nu toe geleerd heeft en begint opnieuw.', interests_reset_hint: 'Je likes, bewaarde posts en reacties blijven gewoon staan; alleen het algoritme vergeet ze.',
    st_regions: 'Regio’s (globale locatie)', st_interests: 'Populaire onderwerpen', st_liked_countries: 'Meest gelikete landen',
    st_likes: 'Likes', st_comments: 'Reacties', st_reposts: 'Herplaatsingen', st_commentLikes: 'Likes op reacties', st_watchedSpins: 'Spins helemaal bekeken',
    st_note_geo: 'Locatie is alleen land en regio op basis van de internetverbinding, nooit gps, en alleen van mensen die statistieken hebben toegestaan.',
  });
})();
