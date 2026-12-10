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
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    stickers: 'Stickers', stk_location: 'Location', stk_weather: 'Weather', stk_time: 'Time', stk_mention: 'Mention', stk_hashtag: 'Hashtag', stk_poll: 'Poll', stk_text: 'Text', stk_text_ph: 'Type something…',
    poll_q: 'Ask a question…', poll_yes: 'Yes', poll_no: 'No', use_my_location: 'Use my location', search_place: 'Search a place', add: 'Add',
    location_privacy: 'Only the place name or temperature goes on your story. Your exact location is never saved.', location_denied: 'Location is not available. Allow location for this site or search a place.', weather_unavailable: 'Weather is not available right now.',
    tag_people: 'Tag people', tag_people_hint: 'Who is in this?', cannot_tag: 'Doesn’t allow tags', with_people: 'with', no_tagged: 'No tagged posts yet', tab_tagged: 'Tagged', remove_my_tag: 'Remove me from this post',
    who_can_tag: 'Who can tag you', who_can_tag_sub: 'In posts, stories and mentions', tag_everyone: 'Everyone', tag_following: 'People I follow', tag_nobody: 'Nobody',
    n_tagged: '{u} tagged you in a post.', n_mention_comment: '{u} mentioned you in a comment: {text}',
  });
  Object.assign(I.nl, {
    stickers: 'Stickers', stk_location: 'Locatie', stk_weather: 'Weer', stk_time: 'Tijd', stk_mention: 'Vermelden', stk_hashtag: 'Hashtag', stk_poll: 'Poll', stk_text: 'Tekst', stk_text_ph: 'Typ iets…',
    poll_q: 'Stel een vraag…', poll_yes: 'Ja', poll_no: 'Nee', use_my_location: 'Mijn locatie gebruiken', search_place: 'Zoek een plaats', add: 'Toevoegen',
    location_privacy: 'Alleen de plaatsnaam of temperatuur komt op je story. Je precieze locatie wordt nooit opgeslagen.', location_denied: 'Locatie is niet beschikbaar. Sta locatie toe voor deze site of zoek een plaats.', weather_unavailable: 'Het weer is nu niet beschikbaar.',
    tag_people: 'Mensen taggen', tag_people_hint: 'Wie staat erop?', cannot_tag: 'Staat taggen niet toe', with_people: 'met', no_tagged: 'Nog geen getagde posts', tab_tagged: 'Getagd', remove_my_tag: 'Haal mij uit deze post',
    who_can_tag: 'Wie mag je taggen', who_can_tag_sub: 'In posts, stories en vermeldingen', tag_everyone: 'Iedereen', tag_following: 'Mensen die ik volg', tag_nobody: 'Niemand',
    n_tagged: '{u} heeft je getagd in een post.', n_mention_comment: '{u} noemde je in een reactie: {text}',
  });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { music_links: 'Spotify · SoundCloud · YouTube', music_link: 'Paste a song link', music_link_ph: 'Link from Spotify, SoundCloud or YouTube Music',
    sc_note: 'Played with SoundCloud’s own player.', yt_note: 'Played with YouTube’s privacy-friendly player (no cookies until you press play).' });
  Object.assign(I.nl, { music_links: 'Spotify · SoundCloud · YouTube', music_link: 'Plak een link naar een nummer', music_link_ph: 'Link van Spotify, SoundCloud of YouTube Music',
    sc_note: 'Afgespeeld met de eigen speler van SoundCloud.', yt_note: 'Afgespeeld met de privacyvriendelijke speler van YouTube (geen cookies tot je op play drukt).' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    verify_video: 'Video of your face', vv1: 'Hold your phone at arm’s length and look straight into the camera.', vv2: 'Slowly turn your head left, then right.', vv3: 'Look up and then down.', vv4: 'Say your Kring username out loud. 10–30 seconds is enough.',
    verify_video_btn: 'Record or choose a video', verify_video_ok: 'Video added',
    verify_doc: 'Something with your name on it', verify_doc_text: 'A photo of something that shows your name – for example a handwritten note with your name, your Kring username and today’s date, a letter addressed to you or a press pass. You don’t need to send a passport. Using an ID card or passport? You’ll cover everything except your name and date of birth on the next screen.',
    verify_doc_btn: 'Take or choose a photo', verify_doc_ok: 'Photo added',
    verify_privacy: 'Only the owner of Kring sees your video and photo. They are deleted as soon as your request is decided. No face recognition or AI is used on them.',
    err_verify_video_needed: 'Add a video of your face.', err_verify_doc_needed: 'Add a photo of something with your name on it.', err_verify_video_big: 'That video is too big (max 40 MB). Keep it short.', err_verify_video_long: 'Keep the video under 1 minute.', err_bad_media: 'This file can’t be used.',
    verify_check_hint: 'Check: is it the same person as on the profile and the links? Does the name match? The files are deleted after your decision.', verify_owner_only: 'Only the owner can see the video and photo and decide.', verify_no_proof: 'Old request without video and photo.',
  });
  Object.assign(I.nl, {
    verify_video: 'Filmpje van je gezicht', vv1: 'Houd je telefoon op armlengte en kijk recht in de camera.', vv2: 'Draai je hoofd langzaam naar links en daarna naar rechts.', vv3: 'Kijk omhoog en daarna omlaag.', vv4: 'Zeg je Kring-gebruikersnaam hardop. 10–30 seconden is genoeg.',
    verify_video_btn: 'Filmpje opnemen of kiezen', verify_video_ok: 'Filmpje toegevoegd',
    verify_doc: 'Iets waar je naam op staat', verify_doc_text: 'Een foto van iets waar je naam op staat – bijvoorbeeld een handgeschreven briefje met je naam, je Kring-gebruikersnaam en de datum van vandaag, een brief aan jou of een perskaart. Je hoeft geen paspoort te sturen. Gebruik je een ID-kaart of paspoort? Op het volgende scherm dek je alles af behalve je naam en geboortedatum.',
    verify_doc_btn: 'Foto maken of kiezen', verify_doc_ok: 'Foto toegevoegd',
    verify_privacy: 'Alleen de eigenaar van Kring ziet je filmpje en foto. Ze worden verwijderd zodra je aanvraag beoordeeld is. Er wordt geen gezichtsherkenning of AI op gebruikt.',
    err_verify_video_needed: 'Voeg een filmpje van je gezicht toe.', err_verify_doc_needed: 'Voeg een foto toe van iets waar je naam op staat.', err_verify_video_big: 'Dat filmpje is te groot (max. 40 MB). Houd het kort.', err_verify_video_long: 'Houd het filmpje korter dan 1 minuut.', err_bad_media: 'Dit bestand kan niet gebruikt worden.',
    verify_check_hint: 'Controleer: is het dezelfde persoon als op het profiel en de links? Klopt de naam? De bestanden worden na je besluit verwijderd.', verify_owner_only: 'Alleen de eigenaar kan het filmpje en de foto zien en beslissen.', verify_no_proof: 'Oude aanvraag zonder filmpje en foto.',
  });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    verify_privacy: 'Your video and photo are stored encrypted in the EU. AI Verify checks them first; only if it is unsure does the owner look. They are deleted as soon as your request is decided (at the latest after 30 days).',
    verify_consent: 'I give explicit permission for AI Verify to compare my face video with my name photo to check my identity. I know clear cases are decided automatically and that I can ask for a human review.',
    err_verify_consent_needed: 'Please give permission for the identity check first.', verify_ai_approved: 'AI Verify confirmed you – your badge is active!', verify_ai_rejected: 'AI Verify could not confirm your identity. Check your notifications for the reason.',
    name_on_doc: 'Name on document', show_proof: 'Show video and photo (owner)', n_verify_review: 'AI Verify needs you: a badge request from {u} is unclear.',
  });
  Object.assign(I.nl, {
    verify_privacy: 'Je filmpje en foto worden versleuteld opgeslagen in de EU. AI Verify controleert ze eerst; alleen als de AI twijfelt kijkt de eigenaar mee. Ze worden verwijderd zodra je aanvraag beslist is (uiterlijk na 30 dagen).',
    verify_consent: 'Ik geef uitdrukkelijk toestemming dat AI Verify mijn gezichtsfilmpje vergelijkt met de foto met mijn naam om mijn identiteit te controleren. Ik weet dat duidelijke gevallen automatisch beslist worden en dat ik om een controle door een mens kan vragen.',
    err_verify_consent_needed: 'Geef eerst toestemming voor de identiteitscontrole.', verify_ai_approved: 'AI Verify heeft je bevestigd – je vinkje staat aan!', verify_ai_rejected: 'AI Verify kon je identiteit niet bevestigen. Kijk in je meldingen voor de reden.',
    name_on_doc: 'Naam op document', show_proof: 'Filmpje en foto bekijken (eigenaar)', n_verify_review: 'AI Verify heeft je nodig: een vinkje-aanvraag van {u} is niet duidelijk.',
  });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, {
    search: 'Search', music_more: 'Links & Spotify', deezer_note: 'Song search and 30-second previews by Deezer (France). Music starts by itself in stories and posts.',
    view_once: 'View once', view_once_hint: 'Each person can open this story only one time', view_once_tag: 'View once', viewers: 'Seen by', no_viewers: 'Nobody has seen this yet.', took_screenshot: 'took a screenshot',
    screenshot_reported: 'The creator gets a notice that you took a screenshot.', n_screenshot: '{u} took a screenshot of your story.',
    post_as_duo: 'Post on duo profile', post_as_duo_hint: 'Shows on your shared profile too',
    set_status: 'Set a status', status_title: 'Status', status_sub: 'Text, emoji, song or photo for 24 hours', status_text: 'Your status shows on your profile for 24 hours.', status_ph: 'What are you up to?', status_clear: 'Remove status', status_hint: 'Status photos are checked by AI Guardian.', photo: 'Photo',
    highlights_title: 'Highlights', highlights_sub: 'Keep your best stories on your profile', your_highlights: 'Your highlights', new_highlight: 'New highlight', highlight_name_ph: 'Name, e.g. Summer', pick_stories: 'Tap the stories you want to add.', no_stories_yet: 'You have no stories yet.', new: 'New',
    duo_title: 'Duo profiles', duo_sub: 'A shared profile with a friend', duo_text: 'Make a shared profile with a friend. You both keep your own account; the duo profile only starts when your friend accepts.',
    duo_new: 'New duo profile', duo_partner: 'Your friend’s username', duo_name: 'Name of the duo', duo_handle: 'Duo username', duo_invite: 'Send invite', duo_hint: 'Either of you can end the duo profile at any time.', duo_sent: 'Invite sent!',
    duo_pending: 'waiting for acceptance', duo_active: 'active', duo_leave: 'End duo', duo_badge: 'Duo', duo_first_post: 'Post something and choose “Post on duo profile”.', accept: 'Accept', decline: 'Decline', err_duo_partner: 'That person can’t be invited.',
    n_duo_invite: '{u} invited you to a duo profile: {name}.', n_duo_accepted: '{u} accepted your duo profile {name}.', n_duo_post: '{u} posted on your duo profile {name}.',
    twofa_title: 'Two-step login', twofa_on: 'Two-step login is on', twofa_off_short: 'Off – recommended', twofa_on_text: 'When you log in on a new device you also need a code from your authenticator app.',
    twofa_text: 'Protect your account with a 6-digit code from an authenticator app (for example Proton Authenticator, Aegis or 2FAS).', twofa_step1: 'Install an authenticator app on your phone.', twofa_step2: 'Tap the button below, or copy the secret key into the app.', twofa_step3: 'Type the 6-digit code from the app to switch it on.',
    twofa_open_app: 'Open in authenticator app', twofa_secret: 'Secret key', twofa_code: 'Code from your app', twofa_enable: 'Switch on', twofa_disable: 'Switch off', twofa_enabled: 'Two-step login is on. Other devices were logged out.', twofa_needed: 'Enter the code from your authenticator app.',
    err_needs_2fa: 'Enter the code from your authenticator app.', err_wrong_2fa: 'That code is not right.', copy: 'Copy',
    sessions_title: 'Logged-in devices', sessions_sub: 'See where you are logged in', this_device: 'this device', logout_others: 'Log out all other devices', n_new_login: 'New login on your account: {d}. Wasn’t you? Change your password.',
  });
  Object.assign(I.nl, {
    search: 'Zoeken', music_more: 'Links & Spotify', deezer_note: 'Nummers zoeken en voorproefjes van 30 seconden via Deezer (Frankrijk). Muziek start vanzelf in stories en posts.',
    view_once: '1x bekijken', view_once_hint: 'Iedereen kan deze story maar één keer openen', view_once_tag: '1x bekijken', viewers: 'Gezien door', no_viewers: 'Nog niemand heeft dit gezien.', took_screenshot: 'maakte een screenshot',
    screenshot_reported: 'De maker krijgt een melding dat je een screenshot hebt gemaakt.', n_screenshot: '{u} heeft een screenshot van je story gemaakt.',
    post_as_duo: 'Op duo-profiel plaatsen', post_as_duo_hint: 'Verschijnt ook op jullie gezamenlijke profiel',
    set_status: 'Status instellen', status_title: 'Status', status_sub: 'Tekst, emoji, liedje of foto voor 24 uur', status_text: 'Je status staat 24 uur op je profiel.', status_ph: 'Waar ben je mee bezig?', status_clear: 'Status weghalen', status_hint: 'Statusfoto’s worden gecontroleerd door AI Guardian.', photo: 'Foto',
    highlights_title: 'Highlights', highlights_sub: 'Bewaar je beste stories op je profiel', your_highlights: 'Jouw highlights', new_highlight: 'Nieuwe highlight', highlight_name_ph: 'Naam, bijv. Zomer', pick_stories: 'Tik op de stories die je wilt toevoegen.', no_stories_yet: 'Je hebt nog geen stories.', new: 'Nieuw',
    duo_title: 'Duo-profielen', duo_sub: 'Een gezamenlijk profiel met een vriend', duo_text: 'Maak een gezamenlijk profiel met een vriend. Jullie houden allebei je eigen account; het duo-profiel start pas als je vriend accepteert.',
    duo_new: 'Nieuw duo-profiel', duo_partner: 'Gebruikersnaam van je vriend', duo_name: 'Naam van het duo', duo_handle: 'Gebruikersnaam van het duo', duo_invite: 'Uitnodiging sturen', duo_hint: 'Jullie kunnen het duo-profiel allebei altijd stoppen.', duo_sent: 'Uitnodiging verstuurd!',
    duo_pending: 'wacht op acceptatie', duo_active: 'actief', duo_leave: 'Duo stoppen', duo_badge: 'Duo', duo_first_post: 'Plaats iets en kies “Op duo-profiel plaatsen”.', accept: 'Accepteren', decline: 'Weigeren', err_duo_partner: 'Die persoon kan niet uitgenodigd worden.',
    n_duo_invite: '{u} nodigt je uit voor een duo-profiel: {name}.', n_duo_accepted: '{u} heeft jullie duo-profiel {name} geaccepteerd.', n_duo_post: '{u} plaatste iets op jullie duo-profiel {name}.',
    twofa_title: 'Inloggen in twee stappen', twofa_on: 'Inloggen in twee stappen staat aan', twofa_off_short: 'Uit – aanbevolen', twofa_on_text: 'Als je inlogt op een nieuw apparaat heb je ook een code uit je authenticator-app nodig.',
    twofa_text: 'Beveilig je account met een 6-cijferige code uit een authenticator-app (bijvoorbeeld Proton Authenticator, Aegis of 2FAS).', twofa_step1: 'Installeer een authenticator-app op je telefoon.', twofa_step2: 'Tik op de knop hieronder, of kopieer de geheime sleutel in de app.', twofa_step3: 'Typ de 6-cijferige code uit de app om het aan te zetten.',
    twofa_open_app: 'Openen in authenticator-app', twofa_secret: 'Geheime sleutel', twofa_code: 'Code uit je app', twofa_enable: 'Aanzetten', twofa_disable: 'Uitzetten', twofa_enabled: 'Inloggen in twee stappen staat aan. Andere apparaten zijn uitgelogd.', twofa_needed: 'Vul de code uit je authenticator-app in.',
    err_needs_2fa: 'Vul de code uit je authenticator-app in.', err_wrong_2fa: 'Die code klopt niet.', copy: 'Kopiëren',
    sessions_title: 'Ingelogde apparaten', sessions_sub: 'Zie waar je bent ingelogd', this_device: 'dit apparaat', logout_others: 'Alle andere apparaten uitloggen', n_new_login: 'Nieuwe inlog op je account: {d}. Was jij dit niet? Verander je wachtwoord.',
  });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { push_title: 'Phone notifications', push_sub: 'Likes, comments, messages and more', push_on: 'Notifications are on!', push_denied: 'Notifications are blocked. Allow them in your phone or browser settings.', push_unsupported: 'This browser can’t show notifications.', push_ios_install: 'On iPhone, first add Kring to your Home Screen, then switch on notifications.', push_enable: 'Turn on', install: 'Install',
    nudge_install_title: 'Get the Kring app', nudge_install_text: 'Faster, full screen and with notifications. No app store needed.', nudge_push_title: 'Never miss a thing', nudge_push_text: 'Turn on notifications for likes, comments and messages.' });
  Object.assign(I.nl, { push_title: 'Meldingen op je telefoon', push_sub: 'Likes, reacties, berichten en meer', push_on: 'Meldingen staan aan!', push_denied: 'Meldingen zijn geblokkeerd. Sta ze toe in de instellingen van je telefoon of browser.', push_unsupported: 'Deze browser kan geen meldingen tonen.', push_ios_install: 'Op iPhone zet je Kring eerst op je beginscherm, daarna kun je meldingen aanzetten.', push_enable: 'Aanzetten', install: 'Installeren',
    nudge_install_title: 'Download de Kring-app', nudge_install_text: 'Sneller, schermvullend en met meldingen. Geen app store nodig.', nudge_push_title: 'Mis niks meer', nudge_push_text: 'Zet meldingen aan voor likes, reacties en berichten.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { label_business: 'Business', label_political: 'Political', label_official: 'Official', label_business_long: 'Business account', label_political_long: 'Political account (party, politician or campaign)', label_official_long: 'Official, verified business',
    ai_detected: 'AI-made (detected)', ai_detected_long: 'Kring’s AI thinks this was made with AI. AI-made posts are shown less on For you.', political_post: 'Politics',
    hide_ai: 'Hide AI-made posts', hide_ai_sub: 'Posts marked or detected as AI-made won’t show in your feeds', less_politics: 'Less politics', less_politics_sub: 'Political posts from people you don’t follow are left out of For you',
    account_type: 'Account type', account_type_sub: 'Shown as a label next to your name', acct_person: 'Person', acct_business: 'Business', acct_political: 'Political' });
  Object.assign(I.nl, { label_business: 'Bedrijf', label_political: 'Politiek', label_official: 'Officieel', label_business_long: 'Zakelijk account', label_political_long: 'Politiek account (partij, politicus of campagne)', label_official_long: 'Officieel, geverifieerd bedrijf',
    ai_detected: 'AI-gemaakt (herkend)', ai_detected_long: 'De AI van Kring denkt dat dit met AI gemaakt is. AI-gemaakte posts komen minder vaak op Voor jou.', political_post: 'Politiek',
    hide_ai: 'AI-gemaakte posts verbergen', hide_ai_sub: 'Posts die als AI-gemaakt gemarkeerd of herkend zijn, zie je niet meer in je feeds', less_politics: 'Minder politiek', less_politics_sub: 'Politieke posts van mensen die je niet volgt komen niet op Voor jou',
    account_type: 'Soort account', account_type_sub: 'Wordt als label naast je naam getoond', acct_person: 'Persoon', acct_business: 'Bedrijf', acct_political: 'Politiek' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { acc_switch: 'Switch account', acc_switch_sub: 'Up to 4 accounts on this device', acc_add: 'Add account', acc_add_sub: '{n} of {max} used', acc_full: 'You can have up to {n} accounts on this device', acc_switched: 'Now using @{u}', acc_adding: 'Log in or sign up with another account. Your current account stays logged in.',
    err_max_accounts: 'You already have 4 accounts on this device. Log out of one first.',
    ins_title: 'Anonymous insights', ins_text: 'Only groups of at least {n} adults who allowed statistics. Nothing here points to one person, so this is what you may sell or share.', ins_none: 'No group has {n} people yet ({c} adults allowed statistics).' });
  Object.assign(I.nl, { acc_switch: 'Wissel van account', acc_switch_sub: 'Tot 4 accounts op dit apparaat', acc_add: 'Account toevoegen', acc_add_sub: '{n} van {max} gebruikt', acc_full: 'Je kunt maximaal {n} accounts op dit apparaat hebben', acc_switched: 'Je gebruikt nu @{u}', acc_adding: 'Log in of maak een account aan met een ander account. Je huidige account blijft ingelogd.',
    err_max_accounts: 'Je hebt al 4 accounts op dit apparaat. Log er eerst één uit.',
    ins_title: 'Anonieme inzichten', ins_text: 'Alleen groepen van minstens {n} volwassenen die statistieken toestaan. Niks hiervan wijst naar één persoon, dus dit mag je verkopen of delen.', ins_none: 'Nog geen groep heeft {n} mensen ({c} volwassenen staan statistieken toe).' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { cover_title: 'Cover your document', cover_text: 'Drag over the parts you want to hide. Only this covered photo is sent, the original stays on your phone.', cover_keep: 'Keep visible: your name and date of birth (photo is optional)', cover_hide: 'Cover: document number, citizen service number (BSN), the code lines at the bottom, signature, address and everything else', cover_undo: 'Undo', cover_none: 'Nothing to cover', cover_done: 'Done', cover_sure: 'You didn’t cover anything. Is this a note without ID numbers?',
    doc_auto_blurred: 'Automatically pixelated: numbers on this document were not covered. Use the name the AI read above.' });
  Object.assign(I.nl, { cover_title: 'Dek je document af', cover_text: 'Sleep over de delen die je wilt verbergen. Alleen deze afgedekte foto wordt verstuurd, het origineel blijft op je telefoon.', cover_keep: 'Zichtbaar laten: je naam en geboortedatum (foto mag, hoeft niet)', cover_hide: 'Afdekken: documentnummer, BSN, de codestrook onderaan, handtekening, adres en al het andere', cover_undo: 'Ongedaan maken', cover_none: 'Niks af te dekken', cover_done: 'Klaar', cover_sure: 'Je hebt niks afgedekt. Is dit een briefje zonder ID-nummers?',
    doc_auto_blurred: 'Automatisch gepixeld: er stonden nummers op dit document die niet afgedekt waren. Gebruik de naam die de AI hierboven las.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { biz_title: 'Business details (KVK)', biz_needed: 'Selling ads or insights counts as running a business. In the Netherlands you register with KVK first. Until you fill in a KVK number here, ads and insights sales are switched off.', biz_ok: 'Registered. Ads and insights are switched on, and these details are shown on the legal pages as the law requires.',
    biz_name: 'Business name', biz_kvk: 'KVK number', biz_btw: 'VAT number (btw-id)', biz_address: 'Business address', biz_email: 'Business email', biz_hint: 'Shown publicly in the privacy policy and terms. Use the VAT ID (btw-id), not your citizen service number.',
    err_business_needed: 'First fill in your KVK details in Kring HQ.', err_bad_kvk: 'A KVK number has 8 digits.', err_bad_btw: 'A Dutch VAT ID looks like NL123456789B01.',
    imprint_title: 'Who runs Kring', imprint_hobby: 'Kring is currently a non-commercial project: no ads, subscriptions or data are sold.' });
  Object.assign(I.nl, { biz_title: 'Bedrijfsgegevens (KVK)', biz_needed: 'Advertenties of inzichten verkopen telt als ondernemen. In Nederland schrijf je je daarvoor eerst in bij KVK. Tot je hier een KVK-nummer invult, staan advertenties en de verkoop van inzichten uit.', biz_ok: 'Ingeschreven. Advertenties en inzichten staan aan, en deze gegevens staan op de juridische pagina’s zoals de wet vraagt.',
    biz_name: 'Bedrijfsnaam', biz_kvk: 'KVK-nummer', biz_btw: 'Btw-id', biz_address: 'Bedrijfsadres', biz_email: 'Zakelijk e-mailadres', biz_hint: 'Wordt openbaar getoond in de privacyverklaring en voorwaarden. Gebruik je btw-id, niet je BSN.',
    err_business_needed: 'Vul eerst je KVK-gegevens in bij Kring HQ.', err_bad_kvk: 'Een KVK-nummer heeft 8 cijfers.', err_bad_btw: 'Een Nederlands btw-id ziet eruit als NL123456789B01.',
    imprint_title: 'Wie Kring runt', imprint_hobby: 'Kring is op dit moment een niet-commercieel project: er worden geen advertenties, abonnementen of gegevens verkocht.' });
})();
(function () { const I = window.KRING_I18N; I.en.acc_switch_btn = 'Switch / add'; I.nl.acc_switch_btn = 'Wissel / toevoegen'; })();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { err_name_owner: 'This name looks too much like the owner of Kring. Choose another one.', err_name_staff: 'Names can’t look like Kring staff or an official account (like admin, support, official or Kring team).', err_name_verified: 'This name looks too much like a verified account. Choose another one.', err_name_famous: 'This name belongs to a well-known person or brand. Only they can use it, after verification. A fan account? Add “fan” to the name.', err_name_fake_badge: 'Badges like ✔ can’t be part of your name. Real badges come from verification.' });
  Object.assign(I.nl, { err_name_owner: 'Deze naam lijkt te veel op de eigenaar van Kring. Kies een andere.', err_name_staff: 'Namen mogen niet lijken op Kring-medewerkers of een officieel account (zoals admin, support, officieel of Kring-team).', err_name_verified: 'Deze naam lijkt te veel op een geverifieerd account. Kies een andere.', err_name_famous: 'Deze naam hoort bij een bekend persoon of merk. Alleen zij mogen hem gebruiken, na verificatie. Een fanaccount? Zet “fan” in de naam.', err_name_fake_badge: 'Vinkjes zoals ✔ mogen niet in je naam. Echte vinkjes krijg je via verificatie.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { forgot_pw: 'Forgot password?', forgot_text: 'Fill in your username or e-mail. If it belongs to an account, we’ll e-mail a link to choose a new password.', forgot_send: 'Send link', forgot_sent: 'If this account exists, an e-mail is on its way. Check your inbox and spam folder. The link works for 1 hour.',
    email_confirmed: 'Your e-mail address is confirmed.', email_unconfirmed: 'Confirm your e-mail', email_send_again: 'Send again', email_sent: 'E-mail sent! Check your inbox.' });
  Object.assign(I.nl, { forgot_pw: 'Wachtwoord vergeten?', forgot_text: 'Vul je gebruikersnaam of e-mail in. Hoort die bij een account, dan mailen we je een link om een nieuw wachtwoord te kiezen.', forgot_send: 'Link versturen', forgot_sent: 'Als dit account bestaat, is er een e-mail onderweg. Kijk in je inbox en spammap. De link werkt 1 uur.',
    email_confirmed: 'Je e-mailadres is bevestigd.', email_unconfirmed: 'Bevestig je e-mail', email_send_again: 'Opnieuw sturen', email_sent: 'E-mail verstuurd! Kijk in je inbox.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { hq_backups: 'Back-ups', bk_title: 'Back-ups', bk_text: 'Every night Kring makes a copy of all data (accounts, posts, comments, messages, settings – not the photo and video files). It is compressed, encrypted and kept for 7 days in the EU. A downloaded copy is encrypted with your data-vault password: keep the file somewhere safe, it is useless without that password.', bk_need_vault: 'Set a data-vault password first (Kring HQ → your own data overview) to download or restore back-ups.', bk_now: 'Make a back-up now', bk_none: 'No back-ups yet. The first one is made within an hour.', bk_rows: 'rows',
    bk_restore: 'Restore', bk_restore_text: 'Puts all data back to the moment of a downloaded back-up. Everything after that is lost (a back-up of the current state is made first). Only use this if something went really wrong.', bk_type_confirm: 'Type RESTORE to confirm', bk_pick_file: 'Choose a .kringbackup file first', bk_restored: 'Restored ({n} rows).', err_bad_backup: 'This is not a valid Kring back-up, or the password doesn’t match.', err_confirm_needed: 'Type RESTORE to confirm.' });
  Object.assign(I.nl, { hq_backups: 'Back-ups', bk_title: 'Back-ups', bk_text: 'Elke nacht maakt Kring een kopie van alle gegevens (accounts, posts, reacties, berichten, instellingen – niet de foto- en videobestanden). Die wordt ingepakt, versleuteld en 7 dagen in de EU bewaard. Een gedownloade kopie is versleuteld met je kluiswachtwoord: bewaar het bestand op een veilige plek, zonder dat wachtwoord is het waardeloos.', bk_need_vault: 'Stel eerst een kluiswachtwoord in (Kring HQ → je eigen gegevensoverzicht) om back-ups te downloaden of terug te zetten.', bk_now: 'Nu een back-up maken', bk_none: 'Nog geen back-ups. De eerste wordt binnen een uur gemaakt.', bk_rows: 'regels',
    bk_restore: 'Terugzetten', bk_restore_text: 'Zet alle gegevens terug naar het moment van een gedownloade back-up. Alles daarna gaat verloren (eerst wordt een back-up van de huidige stand gemaakt). Gebruik dit alleen als er echt iets misging.', bk_type_confirm: 'Typ HERSTEL om te bevestigen', bk_pick_file: 'Kies eerst een .kringbackup-bestand', bk_restored: 'Teruggezet ({n} regels).', err_bad_backup: 'Dit is geen geldige Kring-back-up, of het wachtwoord klopt niet.', err_confirm_needed: 'Typ HERSTEL om te bevestigen.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { vm_video: 'With video (fastest)', vm_links: 'Without video', vm_links_title: 'Prove it with your other socials', vm_links_text: 'Put this code in the bio of one of the accounts you link above (Instagram, TikTok, YouTube, X or your website):', vm_links_after: 'Leave it there until you have your badge. A person checks it, so this takes longer than with a video. No face or ID needed.',
    err_verify_links_needed: 'Add at least one link (starting with https://) to the account with the code.', vm_sent: 'Request sent! The owner will check your links.', vm_sent_found: 'Request sent! Kring already found your code – the owner will take a final look.',
    vm_hq: 'Without video. Code: {code}. Check that this code is in the bio of a linked account.', vm_hq_found: 'Code found automatically on', vm_hq_notfound: 'Code not found automatically (Instagram and TikTok block this) – open the links yourself.' });
  Object.assign(I.nl, { vm_video: 'Met video (snelst)', vm_links: 'Zonder video', vm_links_title: 'Bewijs het met je andere socials', vm_links_text: 'Zet deze code in de bio van een van de accounts die je hierboven linkt (Instagram, TikTok, YouTube, X of je website):', vm_links_after: 'Laat hem staan tot je je vinkje hebt. Een mens kijkt het na, dus dit duurt langer dan met een video. Geen gezicht of ID nodig.',
    err_verify_links_needed: 'Voeg minstens één link toe (die met https:// begint) naar het account met de code.', vm_sent: 'Aanvraag verstuurd! De eigenaar checkt je links.', vm_sent_found: 'Aanvraag verstuurd! Kring heeft je code al gevonden – de eigenaar kijkt nog even mee.',
    vm_hq: 'Zonder video. Code: {code}. Check of deze code in de bio van een gelinkt account staat.', vm_hq_found: 'Code automatisch gevonden op', vm_hq_notfound: 'Code niet automatisch gevonden (Instagram en TikTok blokkeren dat) – open de links zelf.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { inv_title: 'Invite friends', inv_sub: 'Your own link to Kring', inv_text: 'Friends who sign up with your link follow you straight away.', inv_joined: 'Joined with your link ({n})', inv_none: 'Nobody yet – share your link!', inv_share_text: 'Join me on Kring – the European social network without American big tech.', invited_by: 'Invited by @{u}', n_invite_joined: '{u} joined Kring with your invite!',
    err_cannot_message: 'You can’t send this person a message.' });
  Object.assign(I.nl, { inv_title: 'Vrienden uitnodigen', inv_sub: 'Je eigen link naar Kring', inv_text: 'Vrienden die zich met jouw link aanmelden, volgen je meteen.', inv_joined: 'Aangemeld via jouw link ({n})', inv_none: 'Nog niemand – deel je link!', inv_share_text: 'Kom ook op Kring – het Europese sociale netwerk zonder Amerikaanse big tech.', invited_by: 'Uitgenodigd door @{u}', n_invite_joined: '{u} heeft zich aangemeld via jouw uitnodiging!',
    err_cannot_message: 'Je kunt deze persoon geen bericht sturen.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { scan_names: 'Scan all names for impersonation', scan_done: '{n} suspicious account(s) added to the queue' });
  Object.assign(I.nl, { scan_names: 'Alle namen scannen op nadoen', scan_done: '{n} verdacht(e) account(s) in de wachtrij gezet' });
})();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { verify_withdraw: 'Withdraw request', verify_withdraw_q: 'Your video and document are deleted right away. You can send a new request later.' });
  Object.assign(I.nl, { verify_withdraw: 'Aanvraag intrekken', verify_withdraw_q: 'Je video en document worden meteen gewist. Je kunt later een nieuwe aanvraag doen.' }); })();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { agent_bothunter: 'Finds bot accounts: blocks clear bots, sends doubtful ones to you', agent_curator: 'Lets the AI accounts post free-to-use videos as spins', hunt_now: 'Scan for bots now', hunt_done: '{checked} checked · {blocked} blocked · {queued} to the queue', curate_now: 'Let an AI account post a spin', curate_done: '@{u} posted “{t}”', curate_none: 'Nothing suitable found right now – try again.' });
  Object.assign(I.nl, { agent_bothunter: 'Spoort bot-accounts op: blokkeert duidelijke bots, twijfelgevallen gaan naar jou', agent_curator: 'Laat de AI-accounts rechtenvrije video’s als spins plaatsen', hunt_now: 'Nu op bots scannen', hunt_done: '{checked} gecheckt · {blocked} geblokkeerd · {queued} naar de wachtrij', curate_now: 'Laat een AI-account een spin plaatsen', curate_done: '@{u} plaatste “{t}”', curate_none: 'Nu niks geschikts gevonden – probeer het nog eens.' });
})();
(function () {
  const I = window.KRING_I18N;
  Object.assign(I.en, { stk_ask: 'Question', stk_slider: 'Scale', stk_countdown: 'Countdown', ask_default: 'Ask me something!', ask_ph: 'Type something…', ask_sent: 'Sent! Only they can see your answer.', ask_private: 'Only the person who posted this story sees your answer.', ask_answers: 'Answers ({n})', ask_none: 'No answers yet.',
    slider_q: 'How much do you like…?', slider_avg: 'Average', slider_result: '{n} votes · average {a}%', cd_title_ph: 'What are you counting down to?', cd_remind: 'Remind me', cd_reminded: 'Reminder on', cd_done: 'Now!', cd_d: 'd', cd_h: 'h', cd_invalid: 'Fill in a title and a time in the future.',
    draw: 'Draw', draw_size: 'Brush size', flt_none: 'Normal', flt_noord: 'Noord', flt_zomer: 'Zomer', flt_gracht: 'Gracht', flt_retro: 'Retro', flt_mist: 'Mist', flt_nacht: 'Nacht', flt_zw: 'Z/W',
    n_story_answer: '{u} answered your story: {text}', n_countdown: 'Countdown finished: {text}' });
  Object.assign(I.nl, { stk_ask: 'Vraag', stk_slider: 'Schaal', stk_countdown: 'Aftellen', ask_default: 'Vraag me iets!', ask_ph: 'Typ iets…', ask_sent: 'Verstuurd! Alleen zij zien je antwoord.', ask_private: 'Alleen degene die deze story plaatste, ziet je antwoord.', ask_answers: 'Antwoorden ({n})', ask_none: 'Nog geen antwoorden.',
    slider_q: 'Hoe leuk vind je…?', slider_avg: 'Gemiddelde', slider_result: '{n} stemmen · gemiddeld {a}%', cd_title_ph: 'Waar tel je naartoe af?', cd_remind: 'Herinner me', cd_reminded: 'Herinnering staat aan', cd_done: 'Nu!', cd_d: 'd', cd_h: 'u', cd_invalid: 'Vul een titel in en een tijd in de toekomst.',
    draw: 'Tekenen', draw_size: 'Dikte', flt_none: 'Normaal', flt_noord: 'Noord', flt_zomer: 'Zomer', flt_gracht: 'Gracht', flt_retro: 'Retro', flt_mist: 'Mist', flt_nacht: 'Nacht', flt_zw: 'Z/W',
    n_story_answer: '{u} reageerde op je story: {text}', n_countdown: 'Aftellen is klaar: {text}' });
})();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { login_discord: 'Continue with Discord', discord_failed: 'Logging in with Discord didn’t work. Try again.', discord_off: 'Discord login isn’t switched on yet.', discord_link_sub: 'Link it, then log in with Discord', discord_linked: 'Linked – you can log in with Discord', discord_unlink_q: 'Unlink Discord? You can then only log in with your password.', discord_unlink: 'Unlink', discord_now_linked: 'Discord linked! Next time you can log in with Discord.', discord_taken: 'This Discord account is already linked to another Kring account.' });
  Object.assign(I.nl, { login_discord: 'Doorgaan met Discord', discord_failed: 'Inloggen met Discord lukte niet. Probeer het opnieuw.', discord_off: 'Inloggen met Discord staat nog niet aan.', discord_link_sub: 'Koppel het, dan kun je inloggen met Discord', discord_linked: 'Gekoppeld – je kunt inloggen met Discord', discord_unlink_q: 'Discord ontkoppelen? Dan log je alleen nog in met je wachtwoord.', discord_unlink: 'Ontkoppelen', discord_now_linked: 'Discord gekoppeld! Voortaan kun je inloggen met Discord.', discord_taken: 'Dit Discord-account is al aan een ander Kring-account gekoppeld.' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { label_helper: 'Helper', label_helper_long: 'Helps test and improve Kring', dv_label: 'Label', dv_botscore: 'Bot score', dv_security: 'Security (IP addresses)', dv_signup_ip: 'IP at sign-up', dv_last_ip: 'Last IP', dv_same_ip: 'Same IP as', dv_ip_note: 'Kept for security only (logins, spam, bots) and deleted after 90 days.' });
  Object.assign(I.nl, { label_helper: 'Helper', label_helper_long: 'Helpt Kring testen en verbeteren', dv_label: 'Label', dv_botscore: 'Botscore', dv_security: 'Beveiliging (IP-adressen)', dv_signup_ip: 'IP bij aanmelden', dv_last_ip: 'Laatste IP', dv_same_ip: 'Zelfde IP als', dv_ip_note: 'Alleen bewaard voor beveiliging (inloggen, spam, bots) en na 90 dagen gewist.' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { verify_video_gallery: 'Choose a video from your gallery', cover_tap_again: 'Tap Done again to send it like this.' });
  Object.assign(I.nl, { verify_video_gallery: 'Kies een video uit je galerij', cover_tap_again: 'Tik nog een keer op Klaar om hem zo te versturen.' }); })();
(function () { const I = window.KRING_I18N;
  I.en.use_official = 'Use the official @kring account'; I.nl.use_official = 'Officiële @kring-account gebruiken'; })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { search_people: 'Search people', share_msg_ph: 'Add a message (optional)', share_nobody: 'Nobody to send to yet – follow people first.', add_to_story: 'Add to story', copy_link: 'Copy link', share_elsewhere: 'Share via…', share_sent: 'Sent to {n}!', added_to_story: 'Added to your story!', view_post: 'View post', post_gone: 'This post is no longer available.', n_story_share: '{u} shared your post in their story', err_not_shareable: 'This post can’t be shared to a story.' });
  Object.assign(I.nl, { search_people: 'Zoek mensen', share_msg_ph: 'Voeg een bericht toe (mag)', share_nobody: 'Nog niemand om naar te sturen – volg eerst mensen.', add_to_story: 'Aan story toevoegen', copy_link: 'Link kopiëren', share_elsewhere: 'Delen via…', share_sent: 'Verstuurd naar {n}!', added_to_story: 'Toegevoegd aan je story!', view_post: 'Bekijk post', post_gone: 'Deze post is niet meer beschikbaar.', n_story_share: '{u} deelde je post in zijn of haar story', err_not_shareable: 'Deze post kan niet in een story gedeeld worden.' }); })();
(function () { const I = window.KRING_I18N;
  const en = { music: 'Music', sport: 'Sport', gaming: 'Gaming', travel: 'Travel', food: 'Food', animals: 'Animals', nature: 'Nature', fashion: 'Fashion', beauty: 'Beauty', art: 'Art', photography: 'Photography', film: 'Film & series', tech: 'Tech', cars: 'Cars & racing', humor: 'Funny', school: 'School', dance: 'Dance', diy: 'DIY & home', science: 'Science & history', europe: 'Europe' };
  const nl = { music: 'Muziek', sport: 'Sport', gaming: 'Gamen', travel: 'Reizen', food: 'Eten', animals: 'Dieren', nature: 'Natuur', fashion: 'Mode', beauty: 'Beauty', art: 'Kunst', photography: 'Fotografie', film: 'Films & series', tech: 'Tech', cars: 'Auto’s & racen', humor: 'Grappig', school: 'School', dance: 'Dansen', diy: 'Klussen & wonen', science: 'Wetenschap & geschiedenis', europe: 'Europa' };
  for (const k in en) { I.en['cat_' + k] = en[k]; I.nl['cat_' + k] = nl[k]; }
  Object.assign(I.en, { pick_title: 'What do you like?', pick_text: 'Tick what you like – your For you page shows more of it straight away. Untick to see less.', pick_nudge: 'Pick your interests', pick_nudge_sub: 'Then your For you page fits you from the start' });
  Object.assign(I.nl, { pick_title: 'Wat vind je leuk?', pick_text: 'Vink aan wat je leuk vindt – je Voor jou-pagina laat er meteen meer van zien. Vink uit om minder te zien.', pick_nudge: 'Kies je interesses', pick_nudge_sub: 'Dan past je Voor jou-pagina meteen bij jou' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { story_reply_ph: 'Reply to @{u}…', story_reply_sent: 'Sent!', stk_chain: 'You too?', chain_ph: 'e.g. Show your view right now', chain_count: '{n} joined', chain_join: 'Join in' });
  Object.assign(I.nl, { story_reply_ph: 'Reageer op @{u}…', story_reply_sent: 'Verstuurd!', stk_chain: 'Jij ook?', chain_ph: 'bijv. Laat je uitzicht van nu zien', chain_count: '{n} doen mee', chain_join: 'Doe mee' }); })();
(function () { const I = window.KRING_I18N;
  I.en.curate_now = 'Post 5 spins now'; I.nl.curate_now = 'Nu 5 spins plaatsen';
  I.en.curate_done_n = '{n} new spins posted by the AI accounts'; I.nl.curate_done_n = '{n} nieuwe spins geplaatst door de AI-accounts'; })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { n_staff_2fa: 'Two-step verification is now required for mods. Turn it on to keep using Kring HQ.', n_staff_2fa_btn: 'Turn on two-step verification', mod_2fa_title: 'Turn on two-step verification', mod_2fa_text: 'To protect everyone’s data, mods can only use Kring HQ with two-step verification on.', err_mod_needs_2fa: 'Turn on two-step verification first (Settings → Two-step verification).' });
  Object.assign(I.nl, { n_staff_2fa: 'Tweestapsverificatie is nu verplicht voor mods. Zet het aan om Kring HQ te blijven gebruiken.', n_staff_2fa_btn: 'Tweestapsverificatie aanzetten', mod_2fa_title: 'Zet tweestapsverificatie aan', mod_2fa_text: 'Om ieders gegevens te beschermen kunnen mods Kring HQ alleen gebruiken met tweestapsverificatie aan.', err_mod_needs_2fa: 'Zet eerst tweestapsverificatie aan (Instellingen → Tweestapsverificatie).' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { trending: 'Trending', tag_posts: '{n} posts', tag_followers: '{n} followers', tag_top: 'Top', tag_recent: 'Newest', tag_empty: 'No posts yet', tag_empty_text: 'Be the first to use this hashtag!', tag_followed: 'You follow #{t} – you’ll see more of it on For you', tag_unfollowed: 'You no longer follow #{t}', followed_tags: 'Hashtags you follow', followed_tags_none: 'None yet – open a hashtag and tap Follow.' });
  Object.assign(I.nl, { trending: 'Trending', tag_posts: '{n} posts', tag_followers: '{n} volgers', tag_top: 'Top', tag_recent: 'Nieuwste', tag_empty: 'Nog geen posts', tag_empty_text: 'Wees de eerste met deze hashtag!', tag_followed: 'Je volgt #{t} – je ziet er meer van op Voor jou', tag_unfollowed: 'Je volgt #{t} niet meer', followed_tags: 'Hashtags die je volgt', followed_tags_none: 'Nog geen – open een hashtag en tik op Volgen.' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { hq_algo: 'Algorithm', algo_title: 'How For you is doing (real data)', algo_text: 'Likes and quick skips per view over the last 14 days. More likes and fewer skips = people see what they like.', algo_people: 'People', algo_views: 'Views', algo_like: 'Liked', algo_save: 'Saved', algo_share: 'Shared', algo_complete: 'Spins watched to the end', algo_skip: 'Skipped within 2 s', algo_watch: 'Average watch time', algo_rewatch: 'Rewatches',
    algo_ab_none: 'No test running', algo_ab_running: 'A/B test running', algo_ab_since: 'Since {d}. Half of the users (odd account numbers) get version B.', algo_current: '(now)', algo_test: '(test)', algo_ab_hint: 'Green = B does better, red = B does worse. Wait at least 3–7 days and a few hundred views before deciding.',
    algo_start: 'Start a test with new weights', algo_change_b: 'Change version B', algo_promote: 'Use B for everyone', algo_promote_q: 'Version B becomes the algorithm for all users. The test stops.', algo_stop: 'Stop test', algo_same: 'Change at least one value first.',
    algo_w_close: 'People you’re close to', algo_w_interest: 'Your interests', algo_w_quality: 'Post quality', algo_w_picked: 'Ticked interests', algo_w_seen: 'Already seen (0–1)', algo_w_freshH: 'Freshness (hours)', algo_w_help: 'Higher = counts more. Freshness: after this many hours a post counts about half.' });
  Object.assign(I.nl, { hq_algo: 'Algoritme', algo_title: 'Hoe Voor jou het doet (echte data)', algo_text: 'Likes en snelle skips per weergave over de laatste 14 dagen. Meer likes en minder skips = mensen zien wat ze leuk vinden.', algo_people: 'Mensen', algo_views: 'Weergaven', algo_like: 'Geliked', algo_save: 'Opgeslagen', algo_share: 'Gedeeld', algo_complete: 'Spins helemaal bekeken', algo_skip: 'Binnen 2 s weggeswipet', algo_watch: 'Gemiddelde kijktijd', algo_rewatch: 'Opnieuw bekeken',
    algo_ab_none: 'Geen test bezig', algo_ab_running: 'A/B-test bezig', algo_ab_since: 'Sinds {d}. De helft van de gebruikers (oneven accountnummers) krijgt versie B.', algo_current: '(nu)', algo_test: '(test)', algo_ab_hint: 'Groen = B doet het beter, rood = B doet het slechter. Wacht minstens 3–7 dagen en een paar honderd weergaven voordat je kiest.',
    algo_start: 'Start een test met nieuwe gewichten', algo_change_b: 'Versie B aanpassen', algo_promote: 'B voor iedereen gebruiken', algo_promote_q: 'Versie B wordt het algoritme voor alle gebruikers. De test stopt.', algo_stop: 'Test stoppen', algo_same: 'Verander eerst minstens één waarde.',
    algo_w_close: 'Mensen bij wie je dichtbij staat', algo_w_interest: 'Je interesses', algo_w_quality: 'Kwaliteit van de post', algo_w_picked: 'Aangevinkte interesses', algo_w_seen: 'Al gezien (0–1)', algo_w_freshH: 'Versheid (uren)', algo_w_help: 'Hoger = telt zwaarder. Versheid: na zoveel uur telt een post ongeveer half.' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { algo_auto: 'Tune automatically', algo_auto_text: 'Every day AI Analyst tries a small change on half of the users. After at least 5 days and 300 views per group it keeps the change only if people clearly like more and skip less; otherwise it goes back. Then it tries the next one.', algo_history: 'Earlier tests', algo_kept: 'kept', algo_dropped: 'dropped' });
  Object.assign(I.nl, { algo_auto: 'Automatisch bijstellen', algo_auto_text: 'Elke dag probeert AI Analyst een kleine aanpassing bij de helft van de gebruikers. Na minstens 5 dagen en 300 weergaven per groep houdt hij de aanpassing alleen als mensen duidelijk meer liken en minder wegswipen; anders gaat hij terug. Daarna probeert hij de volgende.', algo_history: 'Eerdere tests', algo_kept: 'gehouden', algo_dropped: 'teruggedraaid' }); })();
(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { voted: 'Voted', replied: 'Replied', likes_word: 'Likes', replies_word: 'Replies', no_likes_yet: 'No likes yet.' });
  Object.assign(I.nl, { voted: 'Gestemd', replied: 'Gereageerd', likes_word: 'Likes', replies_word: 'Reacties', no_likes_yet: 'Nog geen likes.' }); })();

(() => { const I = window.KRING_I18N;
  Object.assign(I.en, { ch_kicker: 'Challenge of the day', ch_first_kicker: 'Your first post', ch_title: 'Show your {tag}', ch_text: 'Post a photo or spin with the hashtag and see what others made.', ch_first_text: 'Kring is more fun with you in it! Start with today’s challenge – it only takes a minute.', ch_join: 'Join in',
    ch_uitzicht: 'view', ch_mijnhuisdier: 'pet', ch_eten: 'food', ch_outfit: 'outfit', ch_zonsondergang: 'sunset', ch_mijnstad: 'city or village', ch_throwback: 'throwback', ch_skills: 'skills', ch_mijnkamer: 'room', ch_sport: 'sport', ch_muziek: 'music', ch_natuur: 'nature', ch_vrienden: 'friends', ch_slowmo: 'slow-mo',
    n_challenge: 'Today’s challenge: show your #{tag} 📸 Post something and join in!', n_group_added: '{u} added you to the group “{name}”', n_streak_risk: 'Your 🔥 {n}-day streak with {u} ends tonight – send a message!' });
  Object.assign(I.nl, { ch_kicker: 'Uitdaging van vandaag', ch_first_kicker: 'Je eerste post', ch_title: 'Laat je {tag} zien', ch_text: 'Plaats een foto of spin met de hashtag en kijk wat anderen maakten.', ch_first_text: 'Kring is leuker met jou erbij! Begin met de uitdaging van vandaag – kost maar een minuutje.', ch_join: 'Doe mee',
    ch_uitzicht: 'uitzicht', ch_mijnhuisdier: 'huisdier', ch_eten: 'eten', ch_outfit: 'outfit', ch_zonsondergang: 'zonsondergang', ch_mijnstad: 'stad of dorp', ch_throwback: 'throwback', ch_skills: 'skills', ch_mijnkamer: 'kamer', ch_sport: 'sport', ch_muziek: 'muziek', ch_natuur: 'natuur', ch_vrienden: 'vrienden', ch_slowmo: 'slow-mo',
    n_challenge: 'Uitdaging van vandaag: laat je #{tag} zien 📸 Plaats iets en doe mee!', n_group_added: '{u} heeft je toegevoegd aan de groep “{name}”', n_streak_risk: 'Je 🔥 streak van {n} dagen met {u} stopt vannacht – stuur een bericht!' }); })();

(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { ar_title: 'Algorithm report', ar_updated: 'Updated {d}', ar_next: 'next update {d}', ar_group: 'test group {g}', ar_refresh: 'Rebuild now', ar_strength: 'How well For you knows this person', ar_lvl_high: 'well', ar_lvl_mid: 'reasonably', ar_lvl_low: 'still learning',
    ar_summary: 'Mostly likes {list}.', ar_summary_none: 'Not enough activity yet to know what this person likes.', and: 'and', ar_topics: 'Topics (AI content index)', ar_topics_none: 'No topics learned yet.', ar_new: 'new', ar_avoid: 'Less interested in',
    ar_cats: 'Categories', ar_picked: 'Ticked by the user', ar_followed_tags: 'Followed hashtags', ar_people: 'Closest accounts', ar_countries: 'Countries', ar_hashtags: 'Hashtags', ar_signals: 'Signals (last 60 days)',
    ar_s_views: 'Seen', ar_s_completed: 'Watched fully', ar_s_rewatches: 'Rewatched', ar_s_likes: 'Likes', ar_s_saves: 'Saved', ar_s_comments: 'Comments', ar_s_shares: 'Shared', ar_s_profileVisits: 'Profile visits', ar_s_skips: 'Skipped', ar_s_watchMinutes: 'Minutes watched',
    ar_completion: 'Watched fully', ar_skiprate: 'Skipped', ar_video: 'Share of spins', ar_hours: 'When this person watches (last 30 days)', ar_set_chrono: 'Chronological feed on', ar_set_hideai: 'Hides AI posts', ar_set_lesspol: 'Less politics', ar_set_reset: 'Algorithm reset on {d}',
    ar_note: 'Scores are relative (100 = strongest). Built only from what the person did on Kring; political posts are never learned from. Viewing is logged.' });
  Object.assign(I.nl, { ar_title: 'Algoritme-rapport', ar_updated: 'Bijgewerkt {d}', ar_next: 'volgende update {d}', ar_group: 'testgroep {g}', ar_refresh: 'Nu opnieuw maken', ar_strength: 'Hoe goed Voor jou deze persoon kent', ar_lvl_high: 'goed', ar_lvl_mid: 'redelijk', ar_lvl_low: 'leert nog',
    ar_summary: 'Houdt vooral van {list}.', ar_summary_none: 'Nog te weinig activiteit om te weten wat deze persoon leuk vindt.', and: 'en', ar_topics: 'Onderwerpen (AI-contentindex)', ar_topics_none: 'Nog geen onderwerpen geleerd.', ar_new: 'nieuw', ar_avoid: 'Minder interesse in',
    ar_cats: 'Categorieën', ar_picked: 'Zelf aangevinkt', ar_followed_tags: 'Gevolgde hashtags', ar_people: 'Meest betrokken accounts', ar_countries: 'Landen', ar_hashtags: 'Hashtags', ar_signals: 'Signalen (laatste 60 dagen)',
    ar_s_views: 'Gezien', ar_s_completed: 'Helemaal gekeken', ar_s_rewatches: 'Opnieuw gekeken', ar_s_likes: 'Likes', ar_s_saves: 'Opgeslagen', ar_s_comments: 'Reacties', ar_s_shares: 'Gedeeld', ar_s_profileVisits: 'Profielbezoeken', ar_s_skips: 'Overgeslagen', ar_s_watchMinutes: 'Minuten gekeken',
    ar_completion: 'Helemaal gekeken', ar_skiprate: 'Overgeslagen', ar_video: 'Aandeel spins', ar_hours: 'Wanneer deze persoon kijkt (laatste 30 dagen)', ar_set_chrono: 'Chronologische feed aan', ar_set_hideai: 'Verbergt AI-posts', ar_set_lesspol: 'Minder politiek', ar_set_reset: 'Algoritme gereset op {d}',
    ar_note: 'Scores zijn relatief (100 = sterkst). Alleen gebaseerd op wat de persoon op Kring deed; van politieke posts wordt nooit geleerd. Bekijken wordt gelogd.' }); })();

(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { txt_align: 'Alignment', txt_bg: 'Background', txt_size: 'Text size', font_classic: 'Classic', font_modern: 'Modern', font_neon: 'Neon', font_type: 'Typewriter', font_serif: 'Elegant', font_strong: 'Strong', font_hand: 'Handwritten', new_posts: 'New posts' });
  Object.assign(I.nl, { txt_align: 'Uitlijning', txt_bg: 'Achtergrond', txt_size: 'Tekstgrootte', font_classic: 'Klassiek', font_modern: 'Modern', font_neon: 'Neon', font_type: 'Typemachine', font_serif: 'Sierlijk', font_strong: 'Krachtig', font_hand: 'Handschrift', new_posts: 'Nieuwe posts' }); })();

(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { new_group: 'New group', create_group: 'Create group', group_name_ph: 'Group name', group_n_members: '{n} members', group_add: 'Add people', group_rename: 'Change name', group_mute: 'Mute notifications', group_unmute: 'Turn notifications on', group_leave: 'Leave group', group_leave_q: 'You will no longer get messages from this group.', remove: 'Remove', nothing_found: 'Nobody found',
    streak_days: '{n} days in a row', streak_hint: '🔥 = days in a row you both sent a message. ⏳ = send something today or your streak ends.' });
  Object.assign(I.nl, { new_group: 'Nieuwe groep', create_group: 'Groep maken', group_name_ph: 'Naam van de groep', group_n_members: '{n} leden', group_add: 'Mensen toevoegen', group_rename: 'Naam wijzigen', group_mute: 'Meldingen dempen', group_unmute: 'Meldingen aanzetten', group_leave: 'Groep verlaten', group_leave_q: 'Je krijgt dan geen berichten meer van deze groep.', remove: 'Verwijderen', nothing_found: 'Niemand gevonden',
    streak_days: '{n} dagen op rij', streak_hint: '🔥 = aantal dagen op rij dat jullie allebei een bericht stuurden. ⏳ = stuur vandaag iets, anders stopt je streak.' }); })();

(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { map_title: 'Europe map', map_sub: 'See what people post in each country', map_hint: 'Tap a country to see its posts from the last 30 days.', map_less: 'fewer', map_more: 'more posts', map_posts: '{n} posts in 30 days', map_empty: 'No public posts from here yet.',
    see_translation: 'See translation', see_original: 'See original', translating: 'Translating…',
    stats_title: 'Statistics', stats_sub: 'How your posts and spins are doing', stats_btn: 'Statistics', stats_days: '{n} days', stats_reach: 'Reach', stats_reach_sub: 'different people', stats_views: 'Views', stats_visits: 'Profile visits', stats_new_followers: 'New followers', stats_total: '{n} in total', stats_saves: 'Saves', stats_shares: 'Shares', stats_reposts: 'Reposts',
    stats_views_per_day: 'Views per day', stats_countries: 'Where your viewers are', stats_posts: 'Your posts and spins', stats_avg_watch: 'avg {s} s', stats_completion: '{p}% watched fully', stats_no_posts: 'Post something to see statistics.', stats_note: 'Only counts: you never see who exactly watched your posts (except for stories).', stats_post: 'Statistics', stats_avg: 'Avg watch time', stats_full: 'Watched fully', stats_skipped: 'Skipped', stats_rewatches: 'Rewatched', view_post: 'View post',
    spin_edit: 'Edit spin', spin_edit_hint: 'Trim the start and end, change the speed', spin_edited: '{s} s · {x}×', spin_start: 'Start', spin_end: 'End', spin_speed: 'Speed', spin_length: '{s} s', reset: 'Reset',
    calm_title: 'Calm mode', calm_sub: 'Daily time limit and break reminders', calm_today: 'Today: {m} min on Kring', calm_intro: 'Kring should feel good. Set a limit that suits you.', calm_limit: 'Daily limit', calm_limit_sub: 'When you reach it, Kring asks you to stop for today.', calm_break: 'Break reminder', calm_break_sub: 'A short reminder after this many minutes in a row.', calm_min: '{n} min', off: 'Off',
    calm_note: 'Counted only on this device, only while you actively use Kring. Nothing is sent to us.', calm_limit_title: 'That was it for today', calm_limit_text: 'You reached your daily limit ({m} min). See you tomorrow!', calm_break_title: 'Time for a break?', calm_break_text: 'You have been scrolling for a while. Stretch, drink some water, look outside 🌿', calm_close_app: 'OK, stop for today', calm_15_more: '15 more minutes', calm_take_break: 'Take a break', calm_continue: 'Continue' });
  Object.assign(I.nl, { map_title: 'Europakaart', map_sub: 'Bekijk wat mensen per land posten', map_hint: 'Tik op een land om de posts van de laatste 30 dagen te zien.', map_less: 'minder', map_more: 'meer posts', map_posts: '{n} posts in 30 dagen', map_empty: 'Nog geen openbare posts uit dit land.',
    see_translation: 'Vertaling bekijken', see_original: 'Origineel bekijken', translating: 'Vertalen…',
    stats_title: 'Statistieken', stats_sub: 'Hoe je posts en spins het doen', stats_btn: 'Statistieken', stats_days: '{n} dagen', stats_reach: 'Bereik', stats_reach_sub: 'verschillende mensen', stats_views: 'Weergaven', stats_visits: 'Profielbezoeken', stats_new_followers: 'Nieuwe volgers', stats_total: '{n} in totaal', stats_saves: 'Opgeslagen', stats_shares: 'Gedeeld', stats_reposts: 'Reposts',
    stats_views_per_day: 'Weergaven per dag', stats_countries: 'Waar je kijkers wonen', stats_posts: 'Je posts en spins', stats_avg_watch: 'gem. {s} s', stats_completion: '{p}% helemaal gekeken', stats_no_posts: 'Plaats iets om statistieken te zien.', stats_note: 'Alleen aantallen: je ziet nooit wie precies je posts bekeek (behalve bij stories).', stats_post: 'Statistieken', stats_avg: 'Gem. kijktijd', stats_full: 'Helemaal gekeken', stats_skipped: 'Overgeslagen', stats_rewatches: 'Opnieuw gekeken', view_post: 'Post bekijken',
    spin_edit: 'Spin bewerken', spin_edit_hint: 'Begin en eind inkorten, snelheid aanpassen', spin_edited: '{s} s · {x}×', spin_start: 'Begin', spin_end: 'Eind', spin_speed: 'Snelheid', spin_length: '{s} s', reset: 'Herstellen',
    calm_title: 'Rustmodus', calm_sub: 'Daglimiet en pauzeherinneringen', calm_today: 'Vandaag: {m} min op Kring', calm_intro: 'Kring moet goed voelen. Kies een limiet die bij je past.', calm_limit: 'Daglimiet', calm_limit_sub: 'Als je die bereikt, vraagt Kring of je voor vandaag stopt.', calm_break: 'Pauzeherinnering', calm_break_sub: 'Een korte herinnering na zoveel minuten achter elkaar.', calm_min: '{n} min', off: 'Uit',
    calm_note: 'Wordt alleen op dit apparaat geteld, alleen terwijl je Kring echt gebruikt. Er gaat niks naar ons.', calm_limit_title: 'Dat was het voor vandaag', calm_limit_text: 'Je hebt je daglimiet bereikt ({m} min). Tot morgen!', calm_break_title: 'Tijd voor een pauze?', calm_break_text: 'Je bent al een tijdje aan het scrollen. Even rekken, water drinken, naar buiten kijken 🌿', calm_close_app: 'Oké, stoppen voor vandaag', calm_15_more: 'Nog 15 minuten', calm_take_break: 'Pauze nemen', calm_continue: 'Doorgaan' }); })();

(function () { const I = window.KRING_I18N;
  Object.assign(I.en, { featured_today: 'Featured today', featured_by: 'picked by the AI Editor', n_featured: '⭐ Your post is featured today on Kring!', ch_week_kicker: 'Challenge of the week', agent_editor: 'Picks the best posts of real people every morning and chooses the challenge of the week', editor_now: 'Pick featured posts now', editor_done: '{n} posts featured' });
  Object.assign(I.nl, { featured_today: 'Uitgelicht vandaag', featured_by: 'gekozen door de AI-redacteur', n_featured: '⭐ Je post staat vandaag in Uitgelicht op Kring!', ch_week_kicker: 'Uitdaging van de week', agent_editor: 'Kiest elke ochtend de beste posts van echte mensen en bepaalt de uitdaging van de week', editor_now: 'Nu posts uitlichten', editor_done: '{n} posts uitgelicht' }); })();
