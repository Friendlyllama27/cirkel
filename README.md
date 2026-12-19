# Cirkelutmaningen

**Hur perfekt är din cirkel?** Rita en cirkel på papper eller whiteboard, fota den, och appen mäter hur nära en matematiskt perfekt cirkel den är. Spela solo för att slå ditt personbästa, eller skicka runt en enhet i ett sällskapsspel för 2–12 spelare.

Allt körs i webbläsaren. Bilderna lämnar aldrig enheten.

Appen finns live på https://friendlyllama27.github.io/cirkel/.

## Kom igång

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # enhetstester: poängmatematik + detektorn på syntetiska bilder
npm run build      # statisk sajt i dist/ (fungerar på vilken statisk webbhost som helst)
```

End-to-end-tester (Playwright, dator- och mobilstorlek):

```bash
npx playwright install chromium   # en gång
npx playwright test               # bygger, startar och kör den riktiga appen
# eller med en förinstallerad Chromium: PW_CHROMIUM=/sökväg/till/chrome npx playwright test
```

`npx tsx scripts/gen-fixtures.ts <mapp>` sparar de syntetiska testbilderna som PNG om du vill prova appen utan att rita.

## Teknik

React 19 + TypeScript, Vite, Tailwind CSS 4 och React Router (hash-routing, så att det fungerar på vilken statisk webbhost som helst). Vitest för enhetstester och Playwright för E2E.

## Arkitektur

```
src/
  lib/
    vision/
      imageOps.ts         gråskala, skalning, integralbilder, Sauvola-tröskling, morfologi, komponenter
      paper.ts            hittar papperet, fyrhörning + homografi, återställer bildförhållandet, rätar upp
      circleDetector.ts   CircleDetector: hittar den ritade cirkeln och följer linjen
      contourGrouping.ts  kopplar ihop konturerna från flera penndrag till en cirkelhypotes
    analysis/
      geometry.ts         cirkelanpassning (algebraisk + geometrisk LM), polygon- och momentellips, övertoner
      circleAnalyzer.ts   CircleAnalyzer: r(θ) vid 720 vinklar och alla mätvärden
      scoreCalculator.ts  ScoreCalculator: poängen 0–100 (dokumenterad modell)
    pipeline.ts           bild → detektering → mätning → poäng (+ tillförlitlighetsspärr)
    analysisClient.ts     avkodar bilder och pratar med Web Workern
    tournament.ts         regler för final och turnering
    storage/              DataStore-gränssnitt + implementation med localStorage
    stats.ts              topplistor, personlig statistik, ställning i spel
  workers/analysis.worker.ts
  components/             ImageUploader, ManualAdjust, AnalysisFlow, ResultsDashboard, diagram, Countdown…
  pages/                  Home, Play, SoloGame, MultiplayerGame, TournamentGame, Leaderboard, StatisticsDashboard, AttemptDetail
```

### Varför inte OpenCV.js?

Detektorn behöver bara en handfull operationer (adaptiv tröskling, morfologi, sammanhängande komponenter, en homografi). De är skrivna i ungefär 600 rader TypeScript i stället för att skeppa OpenCV.js (≈8–10 MB WebAssembly). Hela analysdelen är runt 25 kB, så den laddar direkt på mobilen. Den körs i en Web Worker och kan enhetstestas i Node mot syntetiska bilder.

## Cirkeldetektering

1. **Normalisera upplösningen.** Den längsta sidan skalas till 1000 px, så bildens upplösning påverkar inte det som mäts.
2. **Papper och perspektiv.** Det största ljusa området hittas med Otsus tröskel. Om hela arket syns som en tydlig fyrhörning återställs dess verkliga bildförhållande (Zhang & He, 2007). Arket rätas sedan upp till en rektangel sedd rakt framifrån, så att en lutad kamera inte ger en oval. Om ett par av arkets kanter är parallella i bilden går brännvidden inte att räkna ut. Då antas en typisk mobilkameras brännvidd och förhållandet låses till A-format eller Letter. På en whiteboard används tavlans ram på samma sätt.
3. **Bläck.** Sauvola-tröskling följer den lokala ljusstyrkan, så bläcket hittas även i skuggor och ojämnt ljus. En morfologisk stängning överbryggar sedan små avbrott i linjen.
4. **Hypoteser.** En RANSAC-cirkelanpassning körs för varje bläckkomponent av rimlig storlek. Det tål stödlinjer, text eller klotter som rör vid cirkeln. Cirklar som ritats med flera penndrag hanteras med konturgruppering: konturerna från närliggande drag kopplas ihop i korta kedjor, en cirkel anpassas till varje kedja, och alla andra drag som ligger längs den cirkeln läggs till (`contourGrouping.ts`).
5. **Följa linjen.** 720 strålar skickas ut från varje kandidats centrum. Linjen hittas längs varje stråle med subpixelprecision, och linjens **mittlinje** används, så pennans tjocklek spelar ingen roll. Linjer som är uppdelade i flera bitar följs som en cirkel.
6. **Tillförlitlighetsspärr.** Analysen vägrar hellre än att ge poäng när:
   - mindre än 50 % av konturen hittas,
   - formen är för oregelbunden,
   - andra linjer konkurrerar om linjen,
   - eller säkerheten är låg.

   Användaren kan då dra en guidecirkel över sin teckning. Guiden talar bara om för detektorn *var den ska leta*. Poängen mäts fortfarande från bläcket.

## Mätvärden

Med centrum från en geometrisk minsta kvadrat-anpassning, och r(θ) samplat vid 720 vinklar med linjär interpolation mellan konturpunkterna:

| Mätvärde | Definition |
| --- | --- |
| Medelradie R | medelvärdet av r(θ) |
| Medel / RMS / största radiella avvikelse | medel\|r−R\|, √medel(r−R)², max\|r−R\|, alla ÷ R × 100 % |
| Standardavvikelse | stickprovets standardavvikelse för r ÷ R × 100 % |
| Cirkularitet | 4π·Area / Omkrets² |
| Ellipticitet | (a − b)/a för konturens andra moment-ellips (exakt för riktiga ellipser) |
| Centrumstabilitet | RMS-spridningen av centrum anpassade till 8 halvbågar ÷ R |
| Fullständighet | andel vinklar med linje, största luckan i grader |
| Gupp / ojämnhet | RMS av övertonerna 3–8 / över 8 i r(θ) |
| Skarpa hörn | lokal svängvinkel som är mer än 22° större än en cirkels |

## Poäng (0–100)

```
D = √( RMS² + (Ellipticitet / 2√2)² + Ojämnhet² )      effektiv avvikelse, % av R
S = 100 / (1 + (D / 4%)²)                               formpoäng
F = exp( −max(0, saknas − 2%) / 15% )                   fullständighetsfaktor
poäng = S × F
```

- Varje term är ett förhållande till cirkelns egen radie. Det gör poängen **oberoende av storlek och upplösning**, vilket testas vid 500–3000 px och för radier på 30–2000 enheter.
- Oberoende fel adderas i kvadrat. Ovalitet och taggighet ingår redan i RMS. De extra termerna dubblar deras vikt, eftersom det är de fel som folk lägger märke till mest.
- S(0) = 100, och kurvan är platt nära noll, så brus på subpixelnivå kostar nästan ingenting. 4 % avvikelse halverar poängen. Referenspunkter: D = 1 % → 94, 2 % → 80, 3 % → 64.
- En liten lucka där cirkeln stängs (≤ 7°) är gratis. Därefter delas poängen med *e* för varje 15 % kontur som saknas. En halvcirkel kan inte få mer än cirka 4 % av sin formpoäng.

Betyg: Utmärkt ≥ 90, Mycket bra ≥ 75, Bra ≥ 60, Medel ≥ 40, annars Svag.

## Spellägen och data

- **Solo:** kamera eller uppladdning, poäng direkt, försök sparas automatiskt, personbästa, historik och jämförelse med ditt förra och ditt bästa försök (även som lager på avvikelsekartan).
- **Lokalt flerspelarläge:** 2–12 spelare på en enhet, utan tidsgräns. Varje tur har en skärm där enheten lämnas över och en nedräkning 3-2-1.
  - **Spelform:** en knapp väljer mellan vanlig tävling och turnering, för alla antal spelare. Med 2–6 spelare är vanlig tävling förvald, med 7–12 turnering.
  - **Vanlig tävling:** 1–3 omgångar, rankade efter snittpoäng (vid lika vinner bästa enskilda poäng). Med 3 eller fler spelare möts sedan de två bästa i en final.
  - **Turnering:** gruppspel där alla ritar 2 cirklar i slumpad ordning och den bästa räknas. Med 4 eller fler spelare blir det semifinaler 1 mot 4 och 2 mot 3 med en cirkel var, med 2–3 spelare går de två bästa direkt till final.
  - **Finalen:** båda ritar en cirkel. Den som ligger under får fortsätta utmana tills någon inte slår den ledande cirkeln.
  - Returmatch behåller samma spelare, eller så kan du byta spelare.
- **Topplista:** högsta poäng, bästa snitt (≥ 3 försök), mest förbättrad (de 3 senaste mot de 3 första) och senaste försöken, för alla som spelat på enheten.
- **Statistik:** poänghistorik med en linje för personbästa, trend, genomsnittliga mätvärden, fördelning av betyg och det som kostar dig mest poäng.

Data sparas i `localStorage` via gränssnittet `DataStore` (`src/lib/storage/types.ts`). Spelarnas identiteter är stabila mellan spel, så topplistorna summeras rätt.

## Säkerhet

- Inga nätverksanrop, konton, nycklar eller spårning. Bilderna lämnar aldrig enheten. Bara en omkodad miniatyrbild sparas, och den saknar EXIF- och GPS-data.
- Den byggda `index.html` har en strikt Content-Security-Policy (se `vite.config.ts`). `public/_headers` lägger till skydd mot inbäddning och andra headers på webbhotell som stöder det (Cloudflare Pages, Netlify).
- Data som läses från `localStorage` valideras (`src/lib/storage/validate.ts`). Trasig eller handredigerad data tas bort i stället för att krascha appen, och bara JPEG-data-URL:er som appen själv skapat används som bilder.
- Bilder över 40 MB eller 80 megapixlar avvisas innan de avkodas (`src/lib/imageHeader.ts`).

## Begränsningar (ärlig lista)

- **Inget flerspelarläge online, inga konton och inga globala topplistor än.** Det står i appen. Lagringsgränssnittet är där en implementation med till exempel Supabase skulle kopplas in.
- Perspektivkorrigering kräver att **hela arket** (eller tavlans ram) syns. Annars varnar appen för att ingen korrigering gjordes. Vid ren framåtlutning gissas papperets bildförhållande utifrån en typisk mobilkameras brännvidd plus A4/Letter. Ovanliga pappersformat som fotas så kan få en svag oval kvar.
- Testerna använder syntetiska bilder renderade med en hålkameramodell, ljusgradienter, hårda skuggor, brus, stödlinjer, klotter och whiteboardscener. Riktiga mobilbilder av handritade cirklar bör också stickprovas.
- Miniatyrbilder sparas för de 80 senaste försöken för att hålla sig inom webbläsarens lagringsgräns. Äldre försök behåller alla sina siffror.
