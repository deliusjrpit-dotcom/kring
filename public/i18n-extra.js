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
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    reposted_by_one: '{u} reposted', reposted_by_two: '{u} and {v} reposted', reposted_by_more: '{u} and {n} others reposted', liked_by_creator: 'Liked by creator',
    spot_connect: 'Connect Spotify', spot_top: 'Your top songs', spot_recent: 'Recently played', spot_settings_sub: 'Connect your account for quick music',
    spot_connect_text: 'Connect your Spotify account and your top songs and recently played songs appear right away when you add music. No more copying links.',
    spot_privacy: 'Kring only reads your top songs and recently played songs. It never posts anything to Spotify. You can disconnect at any time.',
    spot_linked_as: 'Connected as {n}', spot_linked_text: 'Your top songs and recently played songs now show up when you add music.', spot_disconnect: 'Disconnect Spotify',
    spot_unavailable: 'Spotify connection is not switched on yet by the owner. You can still add songs with a link.', spot_error: 'Connecting Spotify did not work. Try again.', spot_connected: 'Spotify connected!',
    user_data: 'User data', owner_only: 'Only the owner can open this.',
    vault_locked: 'Data vault is locked', vault_locked_text: 'Enter the data vault password. It stays open for 30 minutes.', vault_setup: 'Set up the data vault',
    vault_setup_text: 'User data is protected with a separate, strong password that only you know. Every view is logged.', vault_password: 'Data vault password',
    vault_rules: 'At least 14 characters with upper case, lower case, a number and a symbol.', vault_open: 'Open', vault_create: 'Create data vault', vault_lock: 'Lock',
    err_weak_vault_password: 'Too weak: use at least 14 characters with upper case, lower case, a number and a symbol.', err_vault_locked: 'The data vault is locked.', err_passwords_differ: 'The passwords are not the same.', err_vault_exists: 'The data vault already exists.', err_spotify_off: 'Spotify is not switched on yet.',
    dv_account: 'Account', dv_age: 'Age', dv_role: 'Role', dv_verified: 'Verified', dv_ai: 'AI account', dv_created: 'Joined', dv_last_seen: 'Last active', dv_banned: 'Banned until',
    dv_consent: 'Permissions', dv_c_stats: 'Statistics cookies', dv_c_ads: 'Personalised ads', dv_c_chrono: 'Feed in time order', dv_c_reset: 'Interests reset on',
    dv_activity: 'Activity', dv_posts: 'Photos', dv_spins: 'Spins', dv_moments: 'Moments', dv_comments: 'Comments', dv_likesGiven: 'Likes given', dv_likesReceived: 'Likes received', dv_reposts: 'Reposts', dv_saves: 'Saved', dv_followers: 'Followers', dv_following: 'Following', dv_messagesSent: 'Messages sent', dv_spinsWatched: 'Spins watched', dv_watchMinutes: 'Minutes watched', dv_circles: 'Circles', dv_albums: 'Albums',
    dv_safety: 'Safety', dv_strikes: 'Strikes (30 days)', dv_reports_made: 'Reports made', dv_blocked_by: 'Blocked by', dv_warnings: 'Warnings', dv_reports_against: 'Reports against', dv_modlog: 'Moderation history',
    dv_ai_summary: 'AI Analyst summary', dv_ai_hint: 'Let AI Analyst summarise this user (contact details are not sent to the AI).', dv_ai_go: 'Summarise', ai_offline: 'The AI is not available right now.',
    dv_recent_posts: 'Recent posts', dv_recent_comments: 'Recent comments', dv_note: 'Private messages are never shown here. Opening this page is recorded in the moderation log.',
  });
  Object.assign(I.nl, {
    reposted_by_one: '{u} heeft dit herplaatst', reposted_by_two: '{u} en {v} hebben dit herplaatst', reposted_by_more: '{u} en {n} anderen hebben dit herplaatst', liked_by_creator: 'Geliket door maker',
    spot_connect: 'Spotify koppelen', spot_top: 'Jouw topnummers', spot_recent: 'Recent beluisterd', spot_settings_sub: 'Koppel je account voor snelle muziek',
    spot_connect_text: 'Koppel je Spotify-account, dan staan je topnummers en recent beluisterde nummers meteen klaar als je muziek toevoegt. Geen links meer kopiëren.',
    spot_privacy: 'Kring leest alleen je topnummers en recent beluisterde nummers. Er wordt nooit iets op Spotify geplaatst. Je kunt altijd ontkoppelen.',
    spot_linked_as: 'Gekoppeld als {n}', spot_linked_text: 'Je topnummers en recent beluisterde nummers verschijnen nu als je muziek toevoegt.', spot_disconnect: 'Spotify ontkoppelen',
    spot_unavailable: 'Spotify koppelen is nog niet aangezet door de eigenaar. Je kunt nog steeds nummers toevoegen met een link.', spot_error: 'Spotify koppelen lukte niet. Probeer het opnieuw.', spot_connected: 'Spotify gekoppeld!',
    user_data: 'Gebruikersgegevens', owner_only: 'Alleen de eigenaar kan dit openen.',
    vault_locked: 'Gegevenskluis is op slot', vault_locked_text: 'Vul het wachtwoord van de gegevenskluis in. Hij blijft 30 minuten open.', vault_setup: 'Gegevenskluis instellen',
    vault_setup_text: 'Gebruikersgegevens worden beschermd met een apart, sterk wachtwoord dat alleen jij weet. Elke keer dat je iets bekijkt wordt vastgelegd.', vault_password: 'Wachtwoord gegevenskluis',
    vault_rules: 'Minstens 14 tekens met hoofdletters, kleine letters, een cijfer en een leesteken.', vault_open: 'Openen', vault_create: 'Gegevenskluis aanmaken', vault_lock: 'Op slot',
    err_weak_vault_password: 'Te zwak: gebruik minstens 14 tekens met hoofdletters, kleine letters, een cijfer en een leesteken.', err_vault_locked: 'De gegevenskluis is op slot.', err_passwords_differ: 'De wachtwoorden zijn niet hetzelfde.', err_vault_exists: 'De gegevenskluis bestaat al.', err_spotify_off: 'Spotify is nog niet aangezet.',
    dv_account: 'Account', dv_age: 'Leeftijd', dv_role: 'Rol', dv_verified: 'Geverifieerd', dv_ai: 'AI-account', dv_created: 'Lid sinds', dv_last_seen: 'Laatst actief', dv_banned: 'Verbannen tot',
    dv_consent: 'Toestemmingen', dv_c_stats: 'Statistiekcookies', dv_c_ads: 'Persoonlijke advertenties', dv_c_chrono: 'Feed op tijd', dv_c_reset: 'Interesses gereset op',
    dv_activity: 'Activiteit', dv_posts: 'Foto’s', dv_spins: 'Spins', dv_moments: 'Moments', dv_comments: 'Reacties', dv_likesGiven: 'Likes gegeven', dv_likesReceived: 'Likes gekregen', dv_reposts: 'Herplaatsingen', dv_saves: 'Bewaard', dv_followers: 'Volgers', dv_following: 'Volgend', dv_messagesSent: 'Berichten verstuurd', dv_spinsWatched: 'Spins bekeken', dv_watchMinutes: 'Minuten gekeken', dv_circles: 'Kringen', dv_albums: 'Albums',
    dv_safety: 'Veiligheid', dv_strikes: 'Strikes (30 dagen)', dv_reports_made: 'Meldingen gedaan', dv_blocked_by: 'Geblokkeerd door', dv_warnings: 'Waarschuwingen', dv_reports_against: 'Meldingen over deze gebruiker', dv_modlog: 'Moderatiegeschiedenis',
    dv_ai_summary: 'Samenvatting door AI Analyst', dv_ai_hint: 'Laat AI Analyst deze gebruiker samenvatten (contactgegevens gaan niet naar de AI).', dv_ai_go: 'Samenvatten', ai_offline: 'De AI is nu niet beschikbaar.',
    dv_recent_posts: 'Recente posts', dv_recent_comments: 'Recente reacties', dv_note: 'Privéberichten worden hier nooit getoond. Het openen van deze pagina wordt vastgelegd in het moderatielogboek.',
  });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    download_app: 'Download the app', download_app_sub: 'Kring on your home screen – no app store needed', app_installed: 'Kring is installed! Find it on your home screen.',
    android_step1: 'Open this page in Chrome on your phone.', android_step2: 'Tap the menu (⋮) at the top right.', android_step3: 'Tap “Install app” or “Add to Home screen”. Kring appears between your apps.',
    ios_step1: 'Open this page in Safari.', ios_step2: 'Tap the Share button (square with an arrow).', ios_step3: 'Tap “Add to Home Screen” and then “Add”.',
    install_note: 'Kring installs straight from the website – no Play Store or App Store needed. It updates itself automatically.',
  });
  Object.assign(I.nl, {
    download_app: 'App downloaden', download_app_sub: 'Kring op je beginscherm – zonder app store', app_installed: 'Kring is geïnstalleerd! Je vindt hem op je beginscherm.',
    android_step1: 'Open deze pagina in Chrome op je telefoon.', android_step2: 'Tik rechtsboven op het menu (⋮).', android_step3: 'Tik op “App installeren” of “Toevoegen aan startscherm”. Kring staat dan tussen je apps.',
    ios_step1: 'Open deze pagina in Safari.', ios_step2: 'Tik op de Deel-knop (vierkantje met pijl).', ios_step3: 'Tik op “Zet op beginscherm” en daarna op “Voeg toe”.',
    install_note: 'Kring installeer je rechtstreeks vanaf de website – geen Play Store of App Store nodig. Hij werkt zichzelf automatisch bij.',
  });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { dv_interests: 'Interests (algorithm)', sounds_intro: 'Kring Sounds play along with your post, moment or spin, so everyone hears them.' });
  Object.assign(I.nl, { dv_interests: 'Interesses (algoritme)', sounds_intro: 'Kring Sounds spelen mee bij je post, moment of spin, zodat iedereen ze hoort.' });
})();
