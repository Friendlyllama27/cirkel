import { useCallback, useEffect, useRef, useState } from 'react'
import { ACCEPTED_TYPES } from '../lib/analysisClient'
import { Button, Card, Icon } from './ui'

/** Live camera capture using getUserMedia, with a framing guide. */
function CameraCapture({ onCapture, onClose }: { onCapture: (b: Blob) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
        if (cancelled) return stream.getTracks().forEach((t) => t.stop())
        if (video.current) {
          video.current.srcObject = stream
          await video.current.play()
          setReady(true)
        }
      } catch {
        setError('Camera access was denied or no camera is available. You can still choose a photo from your device.')
      }
    })()
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  const snap = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    c.toBlob((b) => b && onCapture(b), 'image/jpeg', 0.92)
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="relative flex-1 overflow-hidden">
        <video ref={video} playsInline muted className="h-full w-full object-contain" />
        {ready && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="aspect-square w-[62%] max-w-[62vh] rounded-full border-2 border-dashed border-white/50" />
          </div>
        )}
        {error && <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-white/90">{error}</div>}
        <button onClick={onClose} className="absolute top-4 right-4 rounded-full bg-white/15 p-2.5 text-white backdrop-blur" aria-label="Close camera">
          <Icon name="x" />
        </button>
        {ready && <p className="absolute inset-x-0 top-5 text-center text-sm text-white/80">Hold the phone flat above the paper, circle in the middle</p>}
      </div>
      <div className="flex items-center justify-center bg-black py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <button
          onClick={snap}
          disabled={!ready}
          aria-label="Take photo"
          className="h-18 w-18 rounded-full border-4 border-white/80 bg-white transition-transform active:scale-90 disabled:opacity-30"
        />
      </div>
    </div>
  )
}

/**
 * ImageUploader — drag & drop, file picker, and camera (live preview where
 * supported; otherwise the phone's native camera through the file input).
 */
export default function ImageUploader({ onFile, compact = false, title = 'Upload your circle' }: { onFile: (f: Blob) => void; compact?: boolean; title?: string }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const nativeCamera = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const [camera, setCamera] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const accept = useCallback(
    (f: File | Blob | undefined | null) => {
      if (!f) return
      if (f.type && !ACCEPTED_TYPES.includes(f.type)) {
        setError('Unsupported file type. Please use a JPG, PNG or WEBP image.')
        return
      }
      setError(null)
      onFile(f)
    },
    [onFile],
  )

  // Paste from clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))
      if (item) accept(item.getAsFile())
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [accept])

  const openCamera = () => {
    if (typeof navigator.mediaDevices?.getUserMedia === 'function' && window.isSecureContext) setCamera(true)
    else nativeCamera.current?.click()
  }

  return (
    <>
      <Card className={`relative overflow-hidden transition-all ${drag ? 'scale-[1.01] border-ink/40' : ''} ${compact ? 'p-6' : 'p-8 sm:p-12'}`}>
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            accept(e.dataTransfer.files[0])
          }}
          className="flex flex-col items-center text-center"
        >
          <div className="relative mb-6 h-24 w-24">
            <svg viewBox="0 0 100 100" className="absolute inset-0 animate-[spin_18s_linear_infinite] text-line">
              <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="4 8" />
            </svg>
            <div className="absolute inset-4 flex items-center justify-center rounded-full bg-ink text-white">
              <Icon name="camera" size={26} />
            </div>
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
          <p className="mt-2 max-w-md text-sm text-mute">
            Draw a circle on white paper with a dark pen, then take a photo from directly above. Keep the whole sheet in view for automatic perspective correction.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Button size="lg" onClick={openCamera}>
              <Icon name="camera" /> Take photo
            </Button>
            <Button size="lg" variant="secondary" onClick={() => fileInput.current?.click()}>
              <Icon name="upload" /> Choose image
            </Button>
          </div>
          <p className="mt-4 text-xs text-mute">JPG, PNG or WEBP · drag &amp; drop or paste also works</p>
          {error && <p className="mt-3 text-sm font-medium text-bad">{error}</p>}
        </div>
        <input ref={fileInput} type="file" accept={ACCEPTED_TYPES.join(',')} className="hidden" onChange={(e) => (accept(e.target.files?.[0]), (e.target.value = ''))} />
        <input ref={nativeCamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (accept(e.target.files?.[0]), (e.target.value = ''))} />
      </Card>
      {camera && (
        <CameraCapture
          onClose={() => setCamera(false)}
          onCapture={(b) => {
            setCamera(false)
            accept(b)
          }}
        />
      )}
    </>
  )
}
