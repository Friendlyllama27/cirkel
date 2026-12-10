/**
 * Generates synthetic "photos" of drawn circles (PNG) for end-to-end tests
 * and manual checks: npx tsx scripts/gen-fixtures.ts <outDir>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { cameraCorners, circleCurve, handDrawn, photograph } from '../tests/helpers/render'
import type { RGBAImage } from '../src/lib/vision/imageOps'

const out = process.argv[2] ?? 'test-output/fixtures'
mkdirSync(out, { recursive: true })

function save(name: string, img: RGBAImage) {
  const png = new PNG({ width: img.width, height: img.height })
  png.data = Buffer.from(img.data)
  writeFileSync(join(out, name), PNG.sync.write(png))
  console.log('wrote', name)
}

const A4 = { width: 1000, height: 707 }
save('good.png', photograph({ paper: { ...A4, strokes: [{ points: handDrawn(500, 353, 250, 4, 0.7), width: 5 }] }, width: 1000, height: 707, noise: 8 }))
save('wobbly.png', photograph({ paper: { ...A4, strokes: [{ points: handDrawn(500, 353, 250, 2, 3), width: 5 }] }, width: 1000, height: 707, noise: 8 }))
save(
  'tilted.png',
  photograph({
    paper: { ...A4, strokes: [{ points: handDrawn(500, 353, 220, 7, 1), width: 5 }] },
    width: 1280,
    height: 960,
    corners: cameraCorners(1000, 707, 1280, 960, { f: 1000, dist: 1350, tiltX: 30, tiltY: 12, roll: 6 }),
    noise: 8,
    lighting: (x) => 0.65 + 0.35 * (x / 1280),
  }),
)
save('blank.png', photograph({ paper: { ...A4, strokes: [] }, width: 1000, height: 707, noise: 8 }))
save('arc.png', photograph({ paper: { ...A4, strokes: [{ points: circleCurve(500, 353, 250, 300, undefined, 0, 2.6), width: 5 }] }, width: 1000, height: 707, noise: 8 }))
for (const [i, a] of [0.5, 1.2, 2.2, 4].entries())
  save(`player${i + 1}.png`, photograph({ paper: { ...A4, strokes: [{ points: handDrawn(500, 353, 240, 20 + i, a), width: 4 }] }, width: 1000, height: 707, noise: 8, seed: i }))
