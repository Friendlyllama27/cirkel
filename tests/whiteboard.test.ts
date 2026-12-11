import { describe, expect, it } from 'vitest'
import { analyzeContour } from '../src/lib/analysis/circleAnalyzer'
import { calculateScore } from '../src/lib/analysis/scoreCalculator'
import { detectCircle } from '../src/lib/vision/circleDetector'
import { whiteboardScenes } from './helpers/whiteboardScenes'

const scenes = whiteboardScenes()

describe('detector: whiteboard photos', () => {
  for (const scene of scenes) {
    it(`finds the drawn circle: ${scene.name}`, () => {
      const res = detectCircle(scene.image)
      if (!res.ok) throw new Error(`detection failed: ${res.reason}`)
      const truth = calculateScore(
        analyzeContour(
          scene.truth,
          scene.truth.map(() => false),
        )!,
      ).score
      const m = analyzeContour(res.polylines, res.closed)!
      const got = calculateScore(m).score
      // The right stroke, measured correctly: same score as what was drawn…
      expect(Math.abs(got - truth), `truth ${truth.toFixed(1)}, got ${got.toFixed(1)}`).toBeLessThan(scene.name.startsWith('busy') ? 6 : 4)
      // …and the same size (catches a ghost ring or the frame being measured instead).
      if (scene.radiusFrac !== null) {
        const frac = m.meanRadius / Math.min(res.image.width, res.image.height)
        expect(Math.abs(frac / scene.radiusFrac - 1)).toBeLessThan(0.04)
      }
    })
  }

  it('straightens a tilted photo using the board frame when the wall is as bright as the board', () => {
    const scene = scenes.find((s) => s.name.startsWith('board on a white wall'))!
    const res = detectCircle(scene.image)
    expect(res.ok && res.perspectiveCorrected).toBe(true)
    expect(res.ok && res.warnings.some((w) => w.includes('Whiteboard frame'))).toBe(true)
    // Manual adjustment works on the same (straightened) image.
    if (res.ok) {
      const again = detectCircle(scene.image, { hint: res.searchCircle })
      expect(again.ok && again.image.width === res.image.width && again.image.height === res.image.height).toBe(true)
    }
  })

  it('does not warn about several circles when the others are faint leftovers', () => {
    const scene = scenes.find((s) => s.name.startsWith('gray leftover'))!
    const res = detectCircle(scene.image)
    expect(res.ok && res.warnings.some((w) => w.includes('More than one circle'))).toBe(false)
  })

  it('flags strokes recovered from glare as faint', () => {
    const scene = scenes.find((s) => s.name.startsWith('fluorescent'))!
    const res = detectCircle(scene.image)
    expect(res.ok && res.warnings.some((w) => w.includes('very faint'))).toBe(true)
  })
})
