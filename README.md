# Circle Challenge

**How perfect is your circle?** Draw a circle on paper, photograph it, and the app measures how close it is to a mathematically perfect circle. Play solo to beat your personal best, or pass one device around in a local party game with 2–8 players.

Everything runs in the browser. Photos never leave the device.

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests: scoring math + detector on synthetic photos
npm run build      # static site in dist/ (works on any static host)
```

End-to-end tests (Playwright, desktop and mobile viewports):

```bash
npx playwright install chromium   # once
npx playwright test               # builds, serves and drives the real app
# or with a preinstalled Chromium: PW_CHROMIUM=/path/to/chrome npx playwright test
```

`npx tsx scripts/gen-fixtures.ts <dir>` writes the synthetic test photos as PNGs if you want to try the app without drawing.

## Stack

React 19 + TypeScript, Vite, Tailwind CSS 4, React Router (hash routing, so it works on any static host). Vitest for unit tests and Playwright for E2E.

## Architecture

```
src/
  lib/
    vision/
      imageOps.ts         grayscale, resize, integral images, Sauvola threshold, morphology, components
      paper.ts            paper detection, quad + homography, aspect-ratio recovery, rectification
      circleDetector.ts   CircleDetector: finds the drawn circle, traces its stroke
      contourGrouping.ts  links the contours of several pen strokes into one circle hypothesis
    analysis/
      geometry.ts         circle fits (algebraic + geometric LM), polygon & moment ellipse, harmonics
      circleAnalyzer.ts   CircleAnalyzer: r(θ) at 720 angles and all metrics
      scoreCalculator.ts  ScoreCalculator: the 0–100 score (documented model)
    pipeline.ts           image → detection → measurements → score (+ trust gate)
    analysisClient.ts     decodes photos and talks to the Web Worker
    storage/              DataStore interface + localStorage implementation
    stats.ts              leaderboards, personal statistics, game standings
  workers/analysis.worker.ts
  components/             ImageUploader, ManualAdjust, AnalysisFlow, ResultsDashboard, charts, Countdown…
  pages/                  Home, Play, SoloGame, MultiplayerGame, Leaderboard, StatisticsDashboard, AttemptDetail
```

### Why not OpenCV.js?

The detector needs a handful of operations (adaptive threshold, morphology, connected components, a homography). These are implemented in about 600 lines of TypeScript instead of shipping OpenCV.js (≈8–10 MB of WebAssembly). The whole analysis bundle is about 25 kB, so it loads instantly on phones. It runs in a Web Worker, and it can be unit-tested in Node against synthetic photos.

## Circle detection

1. **Normalise resolution.** The longest side is scaled to 1000 px, so the photo's resolution doesn't change what is measured.
2. **Paper and perspective.** The largest bright region is found with Otsu's threshold. If the whole sheet is visible as a clean quadrilateral, its true aspect ratio is recovered (Zhang & He, 2007). The sheet is then warped to a front-on rectangle, so a tilted camera isn't scored as an oval. If one pair of sheet edges is parallel in the photo, the focal length can't be recovered. In that case a typical phone focal length is assumed and the ratio snaps to A-series or Letter paper.
3. **Ink.** Sauvola adaptive thresholding follows local brightness, so ink is still found under shadows and uneven light. A morphological closing then bridges tiny pen gaps.
4. **Hypotheses.** A RANSAC circle fit is run for every sizeable ink component. This tolerates ruled lines, text or scribbles that touch the circle. Circles drawn with several pen strokes are handled by contour grouping: the outlines of neighbouring strokes are linked into short chains, a circle is fitted to each chain, and every other stroke lying along that circle is added (`contourGrouping.ts`).
5. **Tracing.** 720 rays are cast from each candidate's centre. The stroke is located along each ray with sub-pixel precision, and its **centre-line** is used, so pen thickness doesn't matter. Strokes broken into several pieces are traced as one circle.
6. **Trust gate.** The analysis refuses rather than scores when:
   - less than 50 % of the outline is found,
   - the shape is too irregular,
   - other lines compete for the stroke,
   - or confidence is low.

   The user can then drag a guide circle over their drawing. The guide only tells the detector *where to look*. The score is still measured from the ink.

## Measurements

With the centre from a geometric least-squares fit, and r(θ) sampled at 720 angles with linear interpolation between contour points:

| Metric | Definition |
| --- | --- |
| Mean radius R | mean of r(θ) |
| Mean / RMS / max radial deviation | mean\|r−R\|, √mean(r−R)², max\|r−R\|, all ÷ R × 100 % |
| Std. deviation | sample std of r ÷ R × 100 % |
| Circularity | 4π·Area / Perimeter² |
| Ellipticity | (a − b)/a of the second-moment ellipse of the outline (exact for true ellipses) |
| Centre stability | RMS spread of centres fitted to 8 half-arcs ÷ R |
| Completeness | fraction of angles with stroke; largest gap in degrees |
| Wobble / roughness | RMS of harmonics 3–8 / above 8 of r(θ) |
| Sharp corners | local turning angle exceeding a circle's by > 22° |

## Score (0–100)

```
D = √( RMS² + (Ellipticity / 2√2)² + Roughness² )      effective deviation, % of R
S = 100 / (1 + (D / 4%)²)                               shape score
F = exp( −max(0, missing − 2%) / 15% )                  completeness factor
score = S × F
```

- Every term is a ratio of the circle's own radius. This makes the score **scale- and resolution-independent**, which is tested at 500–3000 px and for radii of 30–2000 units.
- Independent errors add in quadrature. Ovalness and jaggedness are already part of RMS. The extra terms double their weight, because those are the defects people notice most.
- S(0) = 100, and the curve is flat near zero, so sub-pixel noise costs almost nothing. 4 % deviation halves the score. Reference points: D = 1 % → 94, 2 % → 80, 3 % → 64.
- A small closing gap (≤ 7°) is free. Beyond that, every 15 % of missing outline divides the score by *e*. A half circle can't score above ~4 % of its shape score.

Ratings: Excellent ≥ 90, Great ≥ 75, Good ≥ 60, Average ≥ 40, otherwise Poor.

## Game modes and data

- **Solo:** camera or upload, instant score, auto-saved attempts, personal best, history, and comparisons with your last attempt and your best (including an overlay on the deviation map).
- **Local multiplayer:** 2–8 named players and 1–3 rounds. Each turn has a hand-off screen, a 3-2-1 countdown and a 15-second drawing timer. Live standings are ranked by average score (ties go to the best single score), followed by a podium. Rematch keeps the same players; you can also change players.
- **Leaderboard:** highest scores, best average (≥ 3 attempts), most improved (last 3 vs first 3) and recent attempts, across everyone who has played on this device.
- **Statistics:** score history with a personal-best line, trend, average measurements, rating distribution and your biggest point-loser.

Data is stored in `localStorage` through the `DataStore` interface (`src/lib/storage/types.ts`). Player identities are stable across games, so leaderboards aggregate correctly.

## Security

- No network requests, accounts, keys or tracking. Photos never leave the device. Only a re-encoded thumbnail is stored, which has no EXIF or GPS data.
- The built `index.html` carries a strict Content-Security-Policy (see `vite.config.ts`). `public/_headers` adds anti-framing and other headers on hosts that support it (Cloudflare Pages, Netlify).
- Data loaded from `localStorage` is validated (`src/lib/storage/validate.ts`). Corrupted or hand-edited data is dropped instead of crashing the app, and only app-generated JPEG data URLs are used as images.
- Images over 40 MB or 80 megapixels are rejected before decoding (`src/lib/imageHeader.ts`).

## Limitations (honest list)

- **No online multiplayer, accounts or global leaderboards yet.** The UI says so. The storage interface is where a Supabase-backed implementation would plug in.
- Perspective correction needs the **whole sheet** visible. Otherwise the app warns that none was applied. With a pure forward tilt, the paper's aspect ratio is inferred from a typical phone focal length plus A4/Letter. Unusual paper formats shot that way may keep a slight oval.
- Tests use synthetic photos rendered with a pinhole-camera model, lighting gradients, hard shadows, noise, ruled lines and clutter. Real phone photos of hand-drawn circles should be spot-checked as well.
- Thumbnails are kept for the latest 80 attempts to stay within browser storage limits. Older attempts keep all their numbers.
