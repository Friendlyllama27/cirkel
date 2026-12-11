/**
 * A set of whiteboard photo scenarios shared by the detector tests and the
 * fixture generator. Each scene has a ground-truth curve so the detected
 * score can be compared with the score of what was actually drawn.
 */
import type { Point } from '../../src/lib/analysis/geometry'
import type { RGBAImage } from '../../src/lib/vision/imageOps'
import { circleCurve, handDrawn, rng } from './render'
import type { Stroke } from './render'
import { frontalCorners, markerStroke, photographWhiteboard } from './whiteboard'
import { cameraCorners } from './render'

export interface Scene {
  name: string
  image: RGBAImage
  /** The circle that was drawn (one or more pen strokes), in board coordinates. */
  truth: Point[][]
  /** Its approximate radius as a fraction of the photo's shorter side, if the view is (near) frontal. */
  radiusFrac: number | null
}

/** Handwriting-like scribble: a row of small loops. */
function words(x0: number, y0: number, n: number, size: number, seed: number): Stroke[] {
  const rand = rng(seed)
  const out: Stroke[] = []
  for (let k = 0; k < n; k++) {
    const pts: Point[] = []
    const xs = x0 + k * size * 1.4
    for (let i = 0; i < 40; i++) {
      const t = (i / 40) * Math.PI * 4
      pts.push({ x: xs + (i / 40) * size + Math.cos(t) * size * 0.25, y: y0 + Math.sin(t) * size * 0.45 + (rand() - 0.5) * 2 })
    }
    out.push(markerStroke(pts, 5, seed + k))
  }
  return out
}

function line(a: Point, b: Point, w = 6, seed = 3): Stroke {
  return markerStroke([a, b], w, seed)
}

function arrow(a: Point, b: Point): Stroke[] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x)
  const h = 25
  return [
    line(a, b),
    line(b, { x: b.x - h * Math.cos(ang - 0.5), y: b.y - h * Math.sin(ang - 0.5) }),
    line(b, { x: b.x - h * Math.cos(ang + 0.5), y: b.y - h * Math.sin(ang + 0.5) }),
  ]
}

const W = 1200,
  H = 900

export function whiteboardScenes(): Scene[] {
  const scenes: Scene[] = []

  // 1. Close-up: board fills the photo, ceiling-light glare right next to the
  //    stroke, and a ghost of a bigger circle that was wiped off earlier.
  {
    const truth = handDrawn(600, 450, 260, 21, 1.2)
    scenes.push({
      name: 'glare and ghost circle',
      truth: [truth],
      radiusFrac: (260 * 1.08) / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 9, 1)],
        ghosts: [{ points: circleCurve(560, 430, 380), width: 16, closed: true }, ...words(80, 80, 6, 30, 5).map((s) => ({ ...s, width: 10 }))],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1.08, -48, -36),
        glare: [{ x: 820, y: 300, rx: 180, ry: 110, angle: 0.3, strength: 0.45 }],
        noise: 8,
        seed: 1,
      }),
    })
  }

  // 2. Frame visible along the top and left with wall behind; other drawings.
  {
    const truth = handDrawn(700, 500, 230, 7, 1.5)
    scenes.push({
      name: 'frame on two sides and other drawings',
      truth: [truth],
      radiusFrac: (230 * 0.95) / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [
          markerStroke(truth, 8, 2),
          ...words(60, 120, 5, 34, 9),
          ...arrow({ x: 150, y: 400 }, { x: 420, y: 480 }),
          // a box
          markerStroke(
            [
              { x: 80, y: 600 },
              { x: 360, y: 600 },
              { x: 360, y: 820 },
              { x: 80, y: 820 },
            ],
            7,
            4,
            true,
          ),
        ],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 0.95, 70, 55),
        noise: 8,
        seed: 2,
      }),
    })
  }

  // 3. The whole board in a tilted photo, a window reflection across it and smudges.
  {
    const BW = 1400,
      BH = 900
    const truth = handDrawn(760, 470, 250, 33, 1)
    scenes.push({
      name: 'whole board, tilted, window reflection',
      truth: [truth],
      radiusFrac: null,
      image: photographWhiteboard({
        boardWidth: BW,
        boardHeight: BH,
        strokes: [markerStroke(truth, 10, 3), ...words(120, 150, 5, 36, 2), line({ x: 120, y: 760 }, { x: 480, y: 700 })],
        frame: 50,
        smudges: [
          { x: 300, y: 450, r: 90, darkness: 0.15 },
          { x: 1150, y: 250, r: 70, darkness: 0.12 },
        ],
        width: 1280,
        height: 960,
        corners: cameraCorners(BW, BH, 1280, 960, { f: 1000, dist: 1900, tiltX: 12, tiltY: -18, roll: 3 }),
        glare: [{ x: 620, y: 400, rx: 300, ry: 55, angle: -0.25, strength: 0.4, sharpness: 2 }],
        lighting: (x) => 0.95 + 0.05 * (x / 1280),
        noise: 8,
        seed: 3,
      }),
    })
  }

  // 4. Strong glare washing out part of the stroke itself.
  {
    const truth = handDrawn(560, 440, 290, 44, 1)
    scenes.push({
      name: 'glare over the stroke',
      truth: [truth],
      radiusFrac: (290 * 1.05) / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 9, 5)],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1.05, -30, -22),
        glare: [
          { x: 760, y: 220, rx: 140, ry: 140, strength: 0.55 },
          { x: 200, y: 720, rx: 220, ry: 90, angle: 0.6, strength: 0.3 },
        ],
        noise: 8,
        seed: 4,
      }),
    })
  }

  // 5. Small circle, frame and marker tray along the bottom, words and a
  //    smaller second circle; a hot glare spot away from the drawing.
  {
    const truth = handDrawn(520, 380, 170, 55, 1.3)
    scenes.push({
      name: 'small circle near the frame, glare spot',
      truth: [truth],
      radiusFrac: 170 / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 7, 6), ...words(760, 160, 4, 40, 3), markerStroke(circleCurve(950, 520, 55), 6, 7, true)],
        ghosts: [line({ x: 100, y: 200 }, { x: 400, y: 700 }, 20)],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1.0, 0, -100),
        glare: [{ x: 300, y: 650, rx: 120, ry: 80, strength: 0.7 }],
        noise: 8,
        seed: 5,
      }),
    })
  }

  // 6. Round ceiling downlights reflected in the glossy board: hard-edged,
  //    blown-out discs (one bigger than the drawn circle's stroke gap), and a
  //    darker exposure.
  {
    const truth = handDrawn(470, 470, 210, 66, 1.4)
    scenes.push({
      name: 'round lamp reflections',
      truth: [truth],
      radiusFrac: 210 / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 8, 8), ...words(80, 820, 6, 30, 4)],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1, 0, 0),
        glare: [
          { x: 900, y: 330, rx: 150, ry: 140, strength: 0.9, sharpness: 4 },
          { x: 920, y: 760, rx: 90, ry: 85, strength: 0.9, sharpness: 4 },
          { x: 300, y: 150, rx: 70, ry: 65, strength: 0.8, sharpness: 3 },
        ],
        exposure: 0.8,
        noise: 10,
        seed: 6,
      }),
    })
  }

  // 7. A fluorescent ceiling panel reflected right across the circle: a
  //    blown-out band that washes out part of the stroke.
  {
    const truth = handDrawn(620, 450, 280, 77, 1)
    scenes.push({
      name: 'fluorescent panel across the circle',
      truth: [truth],
      radiusFrac: 280 / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 9, 9)],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1, 0, 0),
        glare: [{ x: 560, y: 300, rx: 520, ry: 60, angle: 0.15, strength: 0.75, sharpness: 3 }],
        exposure: 0.85,
        noise: 10,
        seed: 7,
      }),
    })
  }

  // 8. A badly wiped board: a big ghost circle and diagrams left from
  //    earlier, the frame running down both sides and a marker tray along the
  //    bottom.
  {
    const truth = handDrawn(600, 420, 200, 88, 1.6)
    const ghosts: Stroke[] = [
      { points: circleCurve(640, 470, 330), width: 14, closed: true },
      { points: circleCurve(250, 260, 120), width: 12, closed: true },
      ...arrow({ x: 900, y: 150 }, { x: 1100, y: 600 }).map((s) => ({ ...s, width: 12 })),
      ...words(700, 780, 6, 36, 12).map((s) => ({ ...s, width: 10 })),
    ]
    scenes.push({
      name: 'ghosts of wiped drawings, frame on both sides',
      truth: [truth],
      radiusFrac: null,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 9, 10), ...words(80, 80, 4, 30, 6)],
        ghosts,
        smudges: [
          { x: 640, y: 470, r: 160, darkness: 0.12 },
          { x: 1000, y: 400, r: 120, darkness: 0.1 },
        ],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 0.82, 108, 60),
        noise: 10,
        seed: 8,
      }),
    })
  }

  // 9. Busy board: the circle shares the board with a bigger curved diagram
  //    (a U-shaped curve), a box and words.
  {
    const truth = handDrawn(820, 360, 190, 99, 1.2)
    const u = circleCurve(320, 380, 250, 300, undefined, 0.15 * Math.PI, 0.95 * Math.PI)
    scenes.push({
      name: 'busy board with a big curve',
      truth: [truth],
      radiusFrac: 190 / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [
          markerStroke(truth, 8, 11),
          markerStroke(u, 8, 12),
          markerStroke(
            [
              { x: 120, y: 90 },
              { x: 520, y: 90 },
              { x: 520, y: 300 },
              { x: 120, y: 300 },
            ],
            7,
            13,
            true,
          ),
          ...words(640, 700, 6, 34, 14),
          ...arrow({ x: 540, y: 200 }, { x: 640, y: 300 }),
        ],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1, 0, 0),
        glare: [{ x: 300, y: 560, rx: 260, ry: 120, strength: 0.4 }],
        noise: 8,
        seed: 9,
      }),
    })
  }

  // 10. A smallish, wobbly circle next to a big box, with the board frame
  //     and the wall visible on the right.
  {
    const truth = handDrawn(330, 560, 130, 110, 2)
    scenes.push({
      name: 'small wobbly circle next to a big box',
      truth: [truth],
      radiusFrac: (130 * 0.9) / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [
          markerStroke(truth, 8, 15),
          markerStroke(
            [
              { x: 560, y: 120 },
              { x: 1050, y: 140 },
              { x: 1040, y: 560 },
              { x: 570, y: 540 },
            ],
            8,
            16,
            true,
          ),
          ...words(120, 140, 5, 34, 17),
        ],
        width: W,
        height: H,
        corners: frontalCorners(W, H, 0.9, -20, 40),
        noise: 8,
        seed: 10,
      }),
    })
  }

  // 11. A badly wiped big circle (clearly visible gray) around the newly
  //     drawn smaller black one.
  {
    const truth = handDrawn(560, 470, 150, 120, 1.5)
    scenes.push({
      name: 'gray leftover circle around the black one',
      truth: [truth],
      radiusFrac: 150 / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: [markerStroke(truth, 8, 18)],
        ghosts: [{ points: circleCurve(600, 440, 360), width: 12, closed: true }, ...words(100, 760, 8, 36, 19).map((s) => ({ ...s, width: 9 }))],
        ghostStrength: 0.45,
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1, 0, 0),
        noise: 8,
        seed: 11,
      }),
    })
  }

  // 12. Dry marker: a gray, streaky stroke with small gaps, plus a hard
  //     glare spot sitting on the stroke.
  {
    const truth = handDrawn(600, 450, 240, 130, 1)
    const rand = rng(131)
    const pieces: Stroke[] = []
    for (let i = 0; i < truth.length;) {
      const len = 90 + Math.floor(rand() * 120)
      pieces.push({ points: truth.slice(i, i + len), width: (t: number) => 6 * (0.7 + 0.3 * Math.sin(t * 9 + i)), darkness: 0.55 + 0.2 * rand() })
      i += len + 20 + Math.floor(rand() * 10)
    }
    scenes.push({
      name: 'dry marker with gaps and glare',
      truth: pieces.map((p) => p.points),
      radiusFrac: 240 / H,
      image: photographWhiteboard({
        boardWidth: W,
        boardHeight: H,
        strokes: pieces,
        width: W,
        height: H,
        corners: frontalCorners(W, H, 1, 0, 0),
        glare: [{ x: 600 + 240 * Math.cos(-0.6), y: 450 + 240 * Math.sin(-0.6), rx: 80, ry: 60, strength: 0.5, sharpness: 2 }],
        noise: 10,
        seed: 12,
      }),
    })
  }

  // 13. Whole board on a white wall, photographed at an angle. The wall is as
  //     bright as the board, so only the frame tells where the board is.
  {
    const BW = 1200,
      BH = 900
    const truth = handDrawn(620, 430, 250, 140, 1)
    scenes.push({
      name: 'board on a white wall, tilted',
      truth: [truth],
      radiusFrac: null,
      image: photographWhiteboard({
        boardWidth: BW,
        boardHeight: BH,
        frame: 45,
        strokes: [markerStroke(truth, 9, 20), ...words(100, 120, 4, 34, 21)],
        wall: [236, 236, 234],
        width: 1280,
        height: 960,
        corners: cameraCorners(BW, BH, 1280, 960, { f: 1000, dist: 1700, tiltX: -15, tiltY: 20, roll: -4 }),
        noise: 8,
        seed: 13,
      }),
    })
  }

  // 14. Modelled on a real photo: a thin black circle drawn over the rings of
  //     many earlier circles that were wiped off, in a portrait photo with
  //     the frame, a shelf and the marker tray running across the whole
  //     width at the top and the bottom. Low resolution, so the black line is
  //     only 1–2 px wide.
  {
    const BW = 900,
      BH = 1000
    const truth = handDrawn(450, 520, 330, 150, 0.8)
    const rand = rng(151)
    const ghosts: Stroke[] = []
    for (let k = 0; k < 9; k++) {
      const rr = 320 + rand() * 60
      ghosts.push({ points: handDrawn(450 + (rand() - 0.5) * 50, 520 + (rand() - 0.5) * 50, rr, 200 + k, 0.8), width: 3 })
    }
    scenes.push({
      name: 'thin line among wiped rings, frame across top and bottom',
      truth: [truth],
      radiusFrac: null,
      image: photographWhiteboard({
        boardWidth: BW,
        boardHeight: BH,
        frame: 40,
        strokes: [markerStroke(truth, 3.5, 22)],
        ghosts,
        ghostStrength: 0.35,
        wall: [90, 85, 75],
        width: 600,
        height: 800,
        // The board is wider than the photo; frame visible at top and bottom.
        corners: frontalCorners(BW, BH, 0.6, 300 - 0.6 * 450, 60),
        glare: [
          { x: 200, y: 260, rx: 60, ry: 30, strength: 0.25, sharpness: 2 },
          { x: 420, y: 250, rx: 60, ry: 30, strength: 0.25, sharpness: 2 },
        ],
        noise: 8,
        seed: 14,
      }),
    })
  }
  return scenes
}
