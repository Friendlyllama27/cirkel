/**
 * Reads an image's pixel dimensions from its file header without decoding it,
 * so absurdly large images ("decompression bombs") can be rejected before the
 * browser tries to allocate memory for them.
 */

export const MAX_FILE_BYTES = 40 * 1024 * 1024 // 40 MB
export const MAX_PIXELS = 80_000_000 // 80 megapixels, well above any phone camera
export const MAX_SIDE = 16_384

export function readImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const u16be = (i: number) => (bytes[i] << 8) | bytes[i + 1]
  const u32be = (i: number) => ((bytes[i] << 24) >>> 0) + (bytes[i + 1] << 16) + (bytes[i + 2] << 8) + bytes[i + 3]
  const u16le = (i: number) => bytes[i] | (bytes[i + 1] << 8)
  const u24le = (i: number) => bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16)
  const ascii = (i: number, n: number) => String.fromCharCode(...bytes.subarray(i, i + n))

  // PNG: signature, then IHDR width/height
  if (bytes.length >= 24 && bytes[0] === 0x89 && ascii(1, 3) === 'PNG' && ascii(12, 4) === 'IHDR') {
    return { width: u32be(16), height: u32be(20) }
  }
  // WEBP: RIFF....WEBP + VP8 / VP8L / VP8X chunk
  if (bytes.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const chunk = ascii(12, 4)
    if (chunk === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff }
    if (chunk === 'VP8L') {
      const b = bytes.subarray(21, 25)
      return { width: 1 + (((b[1] & 0x3f) << 8) | b[0]), height: 1 + (((b[3] & 0x0f) << 10) | (b[2] << 2) | ((b[1] & 0xc0) >> 6)) }
    }
    if (chunk === 'VP8X') return { width: 1 + u24le(24), height: 1 + u24le(27) }
    return null
  }
  // JPEG: walk the markers to the first start-of-frame
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++
        continue
      }
      const marker = bytes[i + 1]
      if (marker === 0xff) {
        i++
        continue
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2
        continue
      }
      const len = u16be(i + 2)
      const isSOF = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
      if (isSOF) return { width: u16be(i + 7), height: u16be(i + 5) }
      if (len < 2) return null
      i += 2 + len
    }
  }
  return null
}

/** Returns an error message if the image is too large to process safely, else null. */
export function checkImageLimits(byteLength: number, size: { width: number; height: number } | null): string | null {
  if (byteLength > MAX_FILE_BYTES) return 'This image file is too large (max 40 MB). Please use a smaller photo.'
  if (size && (size.width > MAX_SIDE || size.height > MAX_SIDE || size.width * size.height > MAX_PIXELS))
    return 'This image is too large to analyse (max 80 megapixels). Please use a smaller photo.'
  return null
}
