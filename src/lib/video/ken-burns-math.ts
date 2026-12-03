import type { FocalPoint, ZoomDirection } from '@/lib/ai/ad-video-storyboard'

/**
 * Pure math behind the client-side "Ken Burns" renderer
 * (`ken-burns-renderer.ts`) — kept separate from the Canvas/MediaRecorder
 * glue so the crop/zoom logic is unit-testable without a browser.
 */

export interface CropRect {
  /** Top-left X of the square source crop, in source-image pixels. */
  sx: number
  /** Top-left Y of the square source crop, in source-image pixels. */
  sy: number
  /** Side length of the square source crop, in source-image pixels. */
  sSize: number
}

/** Scale factor at a given point in the clip (`progress` in [0,1]), the
 *  pan/zoom direction, and the start/end scale bounds. */
export function kenBurnsScale(
  progress: number,
  zoom: ZoomDirection,
  minScale = 1.0,
  maxScale = 1.15,
): number {
  const p = Math.min(Math.max(progress, 0), 1)
  return zoom === 'in' ? minScale + (maxScale - minScale) * p : maxScale - (maxScale - minScale) * p
}

/** Normalized (0..1) point in the image the crop window should favor. */
export function focalPointToFocus(focalPoint: FocalPoint): { x: number; y: number } {
  switch (focalPoint) {
    case 'top':
      return { x: 0.5, y: 0.2 }
    case 'bottom':
      return { x: 0.5, y: 0.8 }
    case 'left':
      return { x: 0.2, y: 0.5 }
    case 'right':
      return { x: 0.8, y: 0.5 }
    default:
      return { x: 0.5, y: 0.5 }
  }
}

/**
 * The square source-image crop window for one animation frame. `sSize`
 * shrinks (zoom "in") or grows (zoom "out") over the clip's duration,
 * anchored toward `focalPoint` but clamped so it never reads outside the
 * source image — an edge-biased focal point (e.g. "right") pulls the
 * window as far that way as the image allows, not further.
 */
export function computeCropRect(
  imageWidth: number,
  imageHeight: number,
  progress: number,
  focalPoint: FocalPoint,
  zoom: ZoomDirection,
  opts: { minScale?: number; maxScale?: number } = {},
): CropRect {
  const minScale = opts.minScale ?? 1.0
  const maxScale = opts.maxScale ?? 1.15
  const baseSize = Math.min(imageWidth, imageHeight)
  const scale = kenBurnsScale(progress, zoom, minScale, maxScale)
  const sSize = baseSize / scale

  const focus = focalPointToFocus(focalPoint)
  const focusX = focus.x * imageWidth
  const focusY = focus.y * imageHeight

  const maxSx = Math.max(imageWidth - sSize, 0)
  const maxSy = Math.max(imageHeight - sSize, 0)
  const sx = Math.min(Math.max(focusX - sSize / 2, 0), maxSx)
  const sy = Math.min(Math.max(focusY - sSize / 2, 0), maxSy)

  return { sx, sy, sSize }
}
