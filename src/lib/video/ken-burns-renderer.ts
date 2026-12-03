import type { VideoStoryboard, VideoOverlay } from '@/lib/ai/ad-video-storyboard'
import { computeCropRect } from './ken-burns-math'

// ============================================================
// Client-side "Ken Burns" video renderer (RQ2026-1001 Fase B).
//
// LeadFlow's own video generation is server-side Python (Pillow +
// numpy + ffmpeg via imageio) and is NOT portable to this app's
// Vercel/Next.js serverless deployment — no ffmpeg binary, no
// persistent process, and typical execution-time limits would be blown
// by per-frame compositing anyway. This is a from-scratch client-side
// equivalent: it animates a single still image's crop/zoom on an
// off-screen <canvas> driven by an AI-generated storyboard
// (ad-video-storyboard.ts), and captures the canvas as a WebM clip via
// `captureStream()` + `MediaRecorder` — entirely in the browser, no
// server rendering step.
//
// Browser-only glue (Canvas/MediaRecorder APIs) — not unit tested, per
// this project's convention that UI/browser-interaction code is proven
// by hand-testing, not Vitest. The actual crop/zoom math it calls
// (`ken-burns-math.ts`) IS unit tested.
// ============================================================

const CANVAS_SIZE = 720
const FPS = 30
const OVERLAY_FADE_SEC = 0.4

// video/mp4 is listed too (migration 070 already allows it in the
// `ad-media` bucket) for a browser that can record H.264 directly but
// not any WebM codec — none do today, but it's a free fallback.
const CANDIDATE_MIME_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4',
]

/** The first MediaRecorder mime type this browser can actually record,
 *  or null if none of them are supported. */
function supportedMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null
  for (const candidate of CANDIDATE_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate
  }
  return null
}

/**
 * Feature-detects everything this renderer depends on. Call this before
 * offering the "Generar video con IA" button so an unsupported browser
 * (e.g. Safari/iOS, which supports neither WebM nor MP4 recording via
 * MediaRecorder) gets a clear message up front — before an image has
 * already been paid for — instead of `new MediaRecorder(...)` throwing
 * `NotSupportedError` mid-render.
 */
export function isKenBurnsRenderingSupported(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof (HTMLCanvasElement.prototype as unknown as { captureStream?: unknown }).captureStream ===
      'function' &&
    supportedMimeType() !== null
  )
}

function pickMimeType(): string {
  const mime = supportedMimeType()
  // Callers are expected to check isKenBurnsRenderingSupported() first;
  // this only fires if that check was skipped.
  if (!mime) throw new Error('video_rendering_unsupported')
  return mime
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // The source is the ad-media bucket's public URL (cross-origin from
    // the app) — without this, drawing it taints the canvas and both
    // captureStream() and any later toBlob()/toDataURL() throw a
    // SecurityError.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image_load_failed'));
    img.src = url;
  });
}

function drawOverlays(
  ctx: CanvasRenderingContext2D,
  overlays: VideoOverlay[],
  tSec: number,
  size: number,
) {
  for (const overlay of overlays) {
    if (tSec < overlay.startSec || tSec > overlay.endSec) continue
    const fadeIn = Math.min((tSec - overlay.startSec) / OVERLAY_FADE_SEC, 1)
    const fadeOut = Math.min((overlay.endSec - tSec) / OVERLAY_FADE_SEC, 1)
    const alpha = Math.max(0, Math.min(fadeIn, fadeOut, 1))
    if (alpha <= 0) continue

    const fontSize = Math.round(size * 0.055)
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const centerY = size * 0.82
    const paddingX = size * 0.04
    const textWidth = ctx.measureText(overlay.text).width
    const boxWidth = Math.min(textWidth + paddingX * 2, size * 0.92)
    const boxHeight = fontSize * 1.8
    const boxX = (size - boxWidth) / 2
    const boxY = centerY - boxHeight / 2
    const radius = 12

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.beginPath()
    ctx.moveTo(boxX + radius, boxY)
    ctx.arcTo(boxX + boxWidth, boxY, boxX + boxWidth, boxY + boxHeight, radius)
    ctx.arcTo(boxX + boxWidth, boxY + boxHeight, boxX, boxY + boxHeight, radius)
    ctx.arcTo(boxX, boxY + boxHeight, boxX, boxY, radius)
    ctx.arcTo(boxX, boxY, boxX + boxWidth, boxY, radius)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(overlay.text, size / 2, centerY)
    ctx.restore()
  }
}

/**
 * Render a short Ken Burns clip from a still image + AI storyboard, and
 * return it as a WebM `Blob` ready to wrap in a `File` and upload like
 * any other attachment. Throws `Error('video_rendering_unsupported')` if
 * the browser lacks `captureStream`/`MediaRecorder` — check
 * `isKenBurnsRenderingSupported()` first to avoid the throw.
 */
export async function renderKenBurnsVideo(
  imageUrl: string,
  storyboard: VideoStoryboard,
  durationSec = 6,
): Promise<Blob> {
  if (!isKenBurnsRenderingSupported()) {
    throw new Error('video_rendering_unsupported')
  }

  const img = await loadImage(imageUrl)
  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_SIZE
  canvas.height = CANVAS_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas_context_unavailable')

  const stream = (
    canvas as HTMLCanvasElement & { captureStream: (fps?: number) => MediaStream }
  ).captureStream(FPS)
  const mimeType = pickMimeType()
  const recorder = new MediaRecorder(stream, { mimeType })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }

  const recordingDone = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
    recorder.onerror = (e) =>
      reject((e as unknown as { error?: Error }).error ?? new Error('media_recorder_error'))
  })

  recorder.start()

  try {
    // Driven by wall-clock elapsed time, NOT a counted number of frames:
    // a background/hidden tab throttles setTimeout to ~1s, and a
    // frame-counted loop would then stretch a "6s" clip over several
    // real minutes (MediaRecorder timestamps frames by real time
    // regardless). Measuring elapsed time and stopping once it reaches
    // `durationSec` means a throttled tab just renders fewer frames,
    // not a longer video.
    const durationMs = durationSec * 1000
    const startedAt = performance.now()
    for (;;) {
      const elapsedMs = performance.now() - startedAt
      const progress = Math.min(elapsedMs / durationMs, 1)
      const tSec = elapsedMs / 1000
      const { sx, sy, sSize } = computeCropRect(
        img.naturalWidth,
        img.naturalHeight,
        progress,
        storyboard.focalPoint,
        storyboard.zoom,
      )
      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
      ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, CANVAS_SIZE, CANVAS_SIZE)
      drawOverlays(ctx, storyboard.overlays, tSec, CANVAS_SIZE)
      if (progress >= 1) break
      await new Promise((resolve) => setTimeout(resolve, 1000 / FPS))
    }
  } finally {
    if (recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((track) => track.stop())
  }

  return recordingDone
}
