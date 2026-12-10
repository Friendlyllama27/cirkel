/**
 * Small, dependency-free image processing toolkit (grayscale, resizing,
 * integral images, adaptive thresholding, morphology, connected components).
 *
 * We implement exactly the handful of operations the detector needs instead of
 * shipping OpenCV.js (~8–10 MB of WebAssembly). That keeps the app fast to load
 * on phones, runs fully client-side in a Web Worker, and — importantly — lets
 * the whole pipeline be unit-tested in Node with synthetic images.
 */

export interface RGBAImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface GrayImage {
  width: number
  height: number
  data: Float32Array
}

export interface BinaryImage {
  width: number
  height: number
  data: Uint8Array
}

export function toGray(img: RGBAImage): GrayImage {
  const { width, height, data } = img
  const out = new Float32Array(width * height)
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    // Rec. 601 luma; alpha-composite over white so transparent PNGs work.
    const a = data[j + 3] / 255
    const l = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2]
    out[i] = l * a + 255 * (1 - a)
  }
  return { width, height, data: out }
}

/** Area-averaging downscale of an RGBA image so that max(width,height) ≤ maxDim. */
export function resizeRGBA(img: RGBAImage, maxDim: number): RGBAImage {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
  if (scale === 1) return img
  const W = Math.max(1, Math.round(img.width * scale))
  const H = Math.max(1, Math.round(img.height * scale))
  const out = new Uint8ClampedArray(W * H * 4)
  const sx = img.width / W
  const sy = img.height / H
  for (let y = 0; y < H; y++) {
    const y0 = y * sy
    const y1 = y0 + sy
    for (let x = 0; x < W; x++) {
      const x0 = x * sx
      const x1 = x0 + sx
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        wsum = 0
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const wy = Math.min(y1, yy + 1) - Math.max(y0, yy)
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const w = wy * (Math.min(x1, xx + 1) - Math.max(x0, xx))
          const k = (Math.min(img.height - 1, yy) * img.width + Math.min(img.width - 1, xx)) * 4
          r += img.data[k] * w
          g += img.data[k + 1] * w
          b += img.data[k + 2] * w
          a += img.data[k + 3] * w
          wsum += w
        }
      }
      const o = (y * W + x) * 4
      out[o] = r / wsum
      out[o + 1] = g / wsum
      out[o + 2] = b / wsum
      out[o + 3] = a / wsum
    }
  }
  return { width: W, height: H, data: out }
}

export function resizeGray(img: GrayImage, W: number, H: number): GrayImage {
  const out = new Float32Array(W * H)
  const sx = img.width / W
  const sy = img.height / H
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0
      let n = 0
      const xs = Math.floor(x * sx),
        xe = Math.max(xs + 1, Math.floor((x + 1) * sx))
      const ys = Math.floor(y * sy),
        ye = Math.max(ys + 1, Math.floor((y + 1) * sy))
      for (let yy = ys; yy < ye && yy < img.height; yy++)
        for (let xx = xs; xx < xe && xx < img.width; xx++) {
          s += img.data[yy * img.width + xx]
          n++
        }
      out[y * W + x] = n ? s / n : 255
    }
  }
  return { width: W, height: H, data: out }
}

/** Summed-area tables of values and squared values (Float64 for precision). */
export function integral(img: GrayImage): { sum: Float64Array; sq: Float64Array } {
  const { width: w, height: h, data } = img
  const W = w + 1
  const sum = new Float64Array(W * (h + 1))
  const sq = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let rs = 0
    let rq = 0
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x]
      rs += v
      rq += v * v
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + rs
      sq[(y + 1) * W + x + 1] = sq[y * W + x + 1] + rq
    }
  }
  return { sum, sq }
}

export function boxBlur(img: GrayImage, radius: number): GrayImage {
  const { width: w, height: h } = img
  const { sum } = integral(img)
  const W = w + 1
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius),
      y1 = Math.min(h, y + radius + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius),
        x1 = Math.min(w, x + radius + 1)
      const s = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]
      out[y * w + x] = s / ((y1 - y0) * (x1 - x0))
    }
  }
  return { width: w, height: h, data: out }
}

/**
 * Sauvola adaptive threshold (Sauvola & Pietikäinen, 2000):
 *   T(x,y) = m · (1 + k · (s / R − 1))
 * where m and s are the local mean and standard deviation. Because the
 * threshold follows the local brightness, ink is found under shadows and
 * uneven lighting where a single global threshold would fail.
 * A pixel is ink if it is below T *and* at least `minContrast` darker than
 * the local mean (suppresses paper texture and JPEG noise in flat areas).
 */
export function sauvola(img: GrayImage, radius: number, k = 0.18, minContrast = 10, mask?: BinaryImage): BinaryImage {
  const { width: w, height: h, data } = img
  const { sum, sq } = integral(img)
  const W = w + 1
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius),
      y1 = Math.min(h, y + radius + 1)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (mask && !mask.data[i]) continue
      const x0 = Math.max(0, x - radius),
        x1 = Math.min(w, x + radius + 1)
      const n = (y1 - y0) * (x1 - x0)
      const s = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]
      const q = sq[y1 * W + x1] - sq[y0 * W + x1] - sq[y1 * W + x0] + sq[y0 * W + x0]
      const m = s / n
      const sd = Math.sqrt(Math.max(0, q / n - m * m))
      const T = m * (1 + k * (sd / 128 - 1))
      const v = data[i]
      if (v < T && m - v > minContrast) out[i] = 1
    }
  }
  return { width: w, height: h, data: out }
}

/** Otsu's global threshold on a gray image (returns a level in 0..255). */
export function otsu(img: GrayImage): number {
  const hist = new Float64Array(256)
  for (const v of img.data) hist[Math.max(0, Math.min(255, Math.round(v)))]++
  const total = img.data.length
  let sumAll = 0
  for (let i = 0; i < 256; i++) sumAll += i * hist[i]
  let wB = 0,
    sumB = 0,
    best = 0,
    level = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sumAll - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > best) {
      best = between
      level = t
    }
  }
  return level
}

function maxFilter1D(src: Uint8Array, dst: Uint8Array, w: number, h: number, r: number, horizontal: boolean, isMax: boolean) {
  const outer = horizontal ? h : w
  const inner = horizontal ? w : h
  for (let o = 0; o < outer; o++) {
    for (let i = 0; i < inner; i++) {
      let v = isMax ? 0 : 1
      const a = Math.max(0, i - r),
        b = Math.min(inner - 1, i + r)
      for (let j = a; j <= b; j++) {
        const p = horizontal ? src[o * w + j] : src[j * w + o]
        if (isMax ? p : !p) {
          v = isMax ? 1 : 0
          break
        }
      }
      if (horizontal) dst[o * w + i] = v
      else dst[i * w + o] = v
    }
  }
}

export function dilate(img: BinaryImage, r: number): BinaryImage {
  if (r <= 0) return img
  const tmp = new Uint8Array(img.data.length)
  const out = new Uint8Array(img.data.length)
  maxFilter1D(img.data, tmp, img.width, img.height, r, true, true)
  maxFilter1D(tmp, out, img.width, img.height, r, false, true)
  return { width: img.width, height: img.height, data: out }
}

export function erode(img: BinaryImage, r: number): BinaryImage {
  if (r <= 0) return img
  const tmp = new Uint8Array(img.data.length)
  const out = new Uint8Array(img.data.length)
  maxFilter1D(img.data, tmp, img.width, img.height, r, true, false)
  maxFilter1D(tmp, out, img.width, img.height, r, false, false)
  return { width: img.width, height: img.height, data: out }
}

export function close(img: BinaryImage, r: number): BinaryImage {
  return erode(dilate(img, r), r)
}

export interface Component {
  label: number
  area: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  /** Pixel indices (y·width + x). */
  pixels: Int32Array
}

/** 8-connected component labelling. */
export function components(img: BinaryImage, minArea = 1): { labels: Int32Array; comps: Component[] } {
  const { width: w, height: h, data } = img
  const labels = new Int32Array(w * h)
  const comps: Component[] = []
  const stack = new Int32Array(w * h)
  let next = 1
  for (let start = 0; start < data.length; start++) {
    if (!data[start] || labels[start]) continue
    const label = next++
    let sp = 0
    stack[sp++] = start
    labels[start] = label
    const pix: number[] = []
    let minX = w,
      minY = h,
      maxX = 0,
      maxY = 0
    while (sp) {
      const p = stack[--sp]
      pix.push(p)
      const x = p % w
      const y = (p - x) / w
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          if (xx < 0 || xx >= w) continue
          const q = yy * w + xx
          if (data[q] && !labels[q]) {
            labels[q] = label
            stack[sp++] = q
          }
        }
      }
    }
    if (pix.length >= minArea) comps.push({ label, area: pix.length, minX, minY, maxX, maxY, pixels: Int32Array.from(pix) })
  }
  return { labels, comps }
}

/** Fill holes: everything not reachable from the border through background becomes foreground. */
export function fillHoles(img: BinaryImage): BinaryImage {
  const { width: w, height: h, data } = img
  const outside = new Uint8Array(w * h)
  const stack: number[] = []
  const push = (p: number) => {
    if (!data[p] && !outside[p]) {
      outside[p] = 1
      stack.push(p)
    }
  }
  for (let x = 0; x < w; x++) {
    push(x)
    push((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    push(y * w)
    push(y * w + w - 1)
  }
  while (stack.length) {
    const p = stack.pop()!
    const x = p % w
    const y = (p - x) / w
    if (x > 0) push(p - 1)
    if (x < w - 1) push(p + 1)
    if (y > 0) push(p - w)
    if (y < h - 1) push(p + w)
  }
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = outside[i] ? 0 : 1
  return { width: w, height: h, data: out }
}

/** Bilinear sample of a binary image treated as 0/1 floats (sub-pixel edges). */
export function sampleBinary(img: BinaryImage, x: number, y: number): number {
  const { width: w, height: h, data } = img
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 0
  const x0 = Math.floor(x),
    y0 = Math.floor(y)
  const x1 = Math.min(w - 1, x0 + 1),
    y1 = Math.min(h - 1, y0 + 1)
  const fx = x - x0,
    fy = y - y0
  const a = data[y0 * w + x0],
    b = data[y0 * w + x1],
    c = data[y1 * w + x0],
    d = data[y1 * w + x1]
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}
