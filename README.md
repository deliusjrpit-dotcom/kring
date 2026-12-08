# Kring

> **Nu online via Cloudflare (gratis, 24/7).** Zie hieronder *Online zetten met Cloudflare*. De oude manieren (eigen laptop, Docker, Oracle) werken nog steeds.

## Online zetten met Cloudflare (aanbevolen)

Kring draait als Cloudflare Worker met Durable Objects (SQLite). **Alle gegevens (database, foto's, video's) staan in de EU-jurisdictie**; niets wordt in Amerika opgeslagen. Vanaf 100 gebruikers verhuist Kring naar volledig Europese hosting (de Node-versie in `server.js` draait op elke Europese server).

1. Maak een gratis account op dash.cloudflare.com.
2. Ga naar **Workers & Pages → Create → Import a repository** en kies de GitHub-repo `kring`.
3. Laat build-instellingen op standaard staan (deploy command: `npx wrangler deploy`) en klik **Deploy**.
4. Open de link (`https://kring.<jouw-naam>.workers.dev`) en maak als eerste je account: dat wordt het eigenaarsaccount.

Instellingen (optioneel, in Cloudflare onder Settings → Variables): `CONTACT_EMAIL`, `OWNER_EMAIL`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `AI_MODERATION=off`, `AI_TEAM=off`, `AI_URL` (eigen Europese AI-server), `LLM_URL` (eigen Ollama).

Lokaal testen: `npx wrangler dev -c wrangler.local.jsonc` (met `EU=off` in `.dev.vars`).

Beperkingen van het gratis plan: video's max 60 MB / 90 sec, opslag ±5 GB in totaal, 100.000 verzoeken per dag.

 – stappenplan

Kring is jouw eigen Europese foto- en spins-app. Hij draait op je eigen computer of server, zonder Amerikaanse diensten. Dit stappenplan legt uit hoe je hem gratis aan de praat krijgt.

---

## Wat zit erin

**Voor gebruikers**
- Feed met foto's en spins, liken (ook met dubbeltik), reacties, opslaan, delen
- Spins: verticaal swipen, autoplay, geluid aan/uit, tabbladen "For you" en "Following"
- Moments: 24 uur zichtbaar, zoals stories
- Profielen, volgen, privéaccount met volgverzoeken, blokkeren
- DM's (privéberichten)
- Zoeken en een Ontdekken-pagina
- **Paspoort:** voeg een land toe aan je post en verzamel vlaggen op je profiel
- **Tijdcapsule:** een post die op slot zit tot een datum, met aftelklok
- **Gedeelde albums:** samen foto's verzamelen met een code, en de app maakt automatisch een recap-spin
- **Kringen:** posts alleen delen met een lijstje mensen ("Beste vrienden", "Familie")
- Verificatievinkje voor bekende personen (aanvragen in de app)
- 12 talen: Engels standaard. Nederlands is volledig vertaald, Duits, Frans, Spaans, Italiaans, Portugees, Pools, Turks, Arabisch, Oekraïens en Indonesisch hebben de belangrijkste schermen vertaald.
- Licht en donker thema
- Installeerbaar als app op telefoon en computer (via "Zet op beginscherm")
- Cookiebanner volgens de EU-regels, je gegevens downloaden, account verwijderen
- Minimumleeftijd 16 jaar

**Voor jou als eigenaar: Kring HQ** (via Instellingen of de zijbalk)
- Overzicht met statistieken en de status van je AI-team
- Meldingen afhandelen, bezwaren beoordelen en vinkjes goedkeuren
- Gebruikers beheren: schorsen (tijdelijk of permanent, ook op e-mailadres), waarschuwen, vinkje geven of afnemen, moderator maken, wachtwoord-resetlink, Kring+ geven en account verwijderen
- Logboek van alles wat het AI-team en je mods doen
- Advertenties: campagnes maken met afbeelding of video, link, land en taal, met teller voor weergaven en klikken

**Het AI-team** (draait gratis op je eigen computer)

| Agent | Wat het doet | Waar het op draait |
|---|---|---|
| AI Guardian | Checkt elke foto, reel, reactie en DM op naaktheid, haat en schelden | NudeNet + een meertalig AI-model (ook Nederlands) |
| AI Judge | Beslist over meldingen; twijfelgevallen gaan naar jou | Mistral (via Ollama) |
| AI Shield | Zet spam- en bot-accounts automatisch 24 uur op slot | Regels |
| AI Verify | Geeft advies over aanvragen voor het vinkje | Mistral |
| AI Helper | Chatbot die gebruikers helpt | Mistral |
| AI Analyst | Dagrapport voor jou om 08:00 | Mistral (of regels) |

Bezwaren beslis jij altijd zelf. Dat moet volgens de EU-wet (DSA).

## Snelstart op Windows (zonder Docker)

1. Dubbelklik **setup.bat** (eenmalig, 10–30 minuten).
2. Dubbelklik **start-kring.bat**. Kring draait op http://localhost:3000. Laat het venster open.
3. **Online zetten:** dubbelklik ook **online.bat**. Er verschijnt een link als `https://iets.trycloudflare.com`. Die link werkt voor iedereen, zonder dat je iets aan je router hoeft te veranderen.
   - Het verkeer loopt via Cloudflare (een Amerikaans bedrijf). Wil je volledig Europees, gebruik dan later een Europese server.
   - De gratis link verandert elke keer dat je online.bat opnieuw start.
   - Uploads via de tunnel mogen maximaal ongeveer 95 MB zijn.
   - Je laptop moet aan blijven staan.

Na een update van de bestanden: sluit het venster van start-kring.bat en start het opnieuw.

---

## Stap 1 – Docker installeren (eenmalig)

Docker is gratis software die de hele app met één commando start.

1. Download **Docker Desktop** voor Windows: https://www.docker.com/products/docker-desktop/
2. Installeer het en start de computer opnieuw op als daarom gevraagd wordt.
3. Open Docker Desktop en wacht tot er "Engine running" staat.

## Stap 2 – Kring klaarzetten

1. Pak het zip-bestand `kring.zip` uit, bijvoorbeeld in `Documenten\kring`.
2. Maak in die map een kopie van `.env.example` en noem de kopie `.env`.
3. Open `.env` met Kladblok en vul bij `OWNER_EMAIL` en `CONTACT_EMAIL` je eigen e-mailadres in. Sla het bestand op.

## Stap 3 – Starten

1. Open de map `kring` in Verkenner.
2. Klik in de adresbalk bovenin, typ `cmd` en druk op Enter. Er opent een zwart venster.
3. Typ dit commando en druk op Enter:

```
docker compose up -d --build
```

De eerste keer duurt dit 5 tot 15 minuten, want Docker downloadt alles, inclusief de AI-modellen (ongeveer 1 GB). Daarna start het binnen een paar seconden.

4. Ga in je browser naar **http://localhost:3000**
5. Maak je account aan met het e-mailadres uit `OWNER_EMAIL`. Jij bent nu de **eigenaar**.

Nu werken de app en AI Guardian.

## Stap 4 – Het volledige AI-team aanzetten (optioneel)

Dit is nodig voor AI Judge, AI Verify, AI Helper en het slimme dagrapport. Je hebt ongeveer 8 GB vrij geheugen (RAM) en 5 GB schijfruimte nodig. Op een gaming-pc gaat het sneller.

```
docker compose --profile ai-team up -d --build
```

De eerste keer wordt Mistral gedownload (ongeveer 4 GB). Check daarna in **Kring HQ > Overzicht** of alle agents op groen staan.

Zonder deze stap werkt alles ook. De agents vallen dan terug op simpele regels, en meldingen komen bij jou terecht.

## Stap 5 – Vrienden laten meedoen

**Op hetzelfde wifi-netwerk (thuis):**
1. Typ `ipconfig` in het zwarte venster en zoek het "IPv4-adres", bijvoorbeeld `192.168.1.23`.
2. Vrienden openen op hun telefoon `http://192.168.1.23:3000`.

**Voor iedereen op internet (gratis):**
1. Maak een gratis domeinnaam bij **deSEC** (Duitse non-profit): https://desec.io. Kies bijvoorbeeld `kring.dedyn.io` en laat hem naar je thuis-IP-adres wijzen.
2. Zet in je router **port forwarding** aan voor de poorten 80 en 443, naar het IP-adres van je pc. Zoek op "port forwarding" plus het merk van je router voor uitleg.
3. Vul in `.env` in: `DOMAIN=kring.dedyn.io` en `APP_URL=https://kring.dedyn.io`
4. Start met HTTPS (Caddy regelt automatisch een gratis certificaat):

```
docker compose --profile online --profile ai-team up -d --build
```

Let op:
- Je pc moet aan blijven staan, anders is Kring offline.
- Sommige providers laten geen port forwarding toe. Bel dan je provider en vraag om een "publiek IPv4-adres".
- Thuisinternet heeft meestal een lage uploadsnelheid. Voor tientallen gebruikers is dat prima, voor duizenden niet.

**Later groeien:** huur een Europese server, bijvoorbeeld bij Hetzner (Duitsland), Scaleway of OVHcloud (Frankrijk). Een kleine server kost een paar euro per maand. Kopieer de map `kring` erheen en gebruik precies dezelfde commando's.

---

## Dagelijks gebruik

| Wat | Commando (in de kring-map) |
|---|---|
| Stoppen | `docker compose --profile ai-team --profile online down` |
| Weer starten | `docker compose --profile ai-team up -d` |
| Bijwerken na nieuwe code | `docker compose --profile ai-team up -d --build` |
| Logboek bekijken | `docker compose logs -f kring` |

**Back-up:** alle gegevens (database, foto's en video's) staan in de map `data`. Kopieer die map regelmatig naar een externe schijf.

**Woordenlijst:** in `moderation-words.txt` zet je woorden die altijd geblokkeerd moeten worden, één per regel.

**Wachtwoord vergeten?** Een gebruiker vraagt het jou of een mod. Jullie maken in Kring HQ > Gebruikers een resetlink en sturen die privé door.

**Strengheid van de AI:** pas `AI_TEXT_BLOCK` en de andere AI-waarden aan in `.env` en start opnieuw.

---

## Geld verdienen

- **Advertenties:** ga naar Kring HQ > Advertenties. Je maakt een campagne, verkoopt de plek aan een bedrijf en ziet weergaven en klikken. Advertenties krijgen automatisch het label "Sponsored" met de naam van de adverteerder (verplicht volgens de DSA).
- **Personalisatie:** alleen op land en taal, en alleen met toestemming. Gebruikers onder de 18 krijgen geen persoonlijke advertenties. Dat regelt de app zelf.
- **Kring+:** de pagina en de extra's staan klaar: een K+-badge en spins tot 3 minuten. Je kunt nu al handmatig Kring+ geven via Kring HQ. Betalen kan later via **Mollie** (Nederlandse betaalprovider). Vraag het me als je zover bent, dan bouw ik de koppeling.

## Juridische checklist voordat je groot gaat

- [ ] Vul `CONTACT_EMAIL` in. Dat is je verplichte contactpunt volgens de DSA en de AVG.
- [ ] Lees de privacyverklaring en voorwaarden (Instellingen > Privacyverklaring). Het zijn sjablonen die passen bij hoe Kring gebouwd is. Laat ze controleren als je veel gebruikers krijgt.
- [ ] Ga je geld verdienen met advertenties of Kring+? Dan moet je je inschrijven bij de **KvK** (bijvoorbeeld als eenmanszaak) en heb je met btw te maken.
- [ ] Handel meldingen over illegale inhoud snel af. Het AI-team helpt, maar jij bent verantwoordelijk.
- [ ] Maak regelmatig een back-up van de map `data`.

---

## Zonder Docker (voor testen)

1. Installeer **Node.js 22** (https://nodejs.org) en **ffmpeg** (https://www.gyan.dev/ffmpeg/builds/, en zet die in je PATH).
2. Typ in de kring-map: `npm install` en daarna `npm start`
3. Open http://localhost:3000

De AI-moderatie werkt dan alleen met de woordenlijst. Wil je de volledige AI? Gebruik dan Docker.

## Technisch overzicht

- `server.js` – de server (Node.js + Express) met alle API's
- `src/` – database (SQLite), videoverwerking (ffmpeg), AI-moderatie en AI-team
- `public/` – de app zelf (geen trackers, geen externe lettertypes of scripts)
- `ai/` – AI Guardian-service (Python: NudeNet + ONNX-tekstmodel)
- `data/` – jouw database en media (wordt automatisch aangemaakt)

Beveiliging: wachtwoorden versleuteld (bcrypt), een cookie met HttpOnly en SameSite, CSRF-bescherming, Content Security Policy en limieten op het aantal verzoeken. Media zijn alleen zichtbaar voor ingelogde gebruikers die ze mogen zien. Locatiegegevens (EXIF) worden uit elke foto en video gehaald. De bot-check werkt zonder Google.
