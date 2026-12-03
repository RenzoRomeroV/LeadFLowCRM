import { generateReply } from './generate'
import type { AiConfig } from './types'

export type FocalPoint = 'center' | 'top' | 'bottom' | 'left' | 'right'
export type ZoomDirection = 'in' | 'out'

export interface VideoOverlay {
  text: string
  startSec: number
  endSec: number
}

export interface VideoStoryboard {
  focalPoint: FocalPoint
  zoom: ZoomDirection
  overlays: VideoOverlay[]
}

const FOCAL_POINTS: FocalPoint[] = ['center', 'top', 'bottom', 'left', 'right']
const ZOOM_DIRECTIONS: ZoomDirection[] = ['in', 'out']
const MAX_OVERLAYS = 3
const MAX_OVERLAY_TEXT_LENGTH = 60

export const DEFAULT_STORYBOARD: VideoStoryboard = {
  focalPoint: 'center',
  zoom: 'in',
  overlays: [],
}

/**
 * The model is asked for strict JSON, but LLMs routinely wrap it in a
 * ```json fence or add stray whitespace — strip that before parsing
 * rather than failing on it.
 */
function stripCodeFence(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  return (fenced ? fenced[1] : raw).trim()
}

function isFocalPoint(v: unknown): v is FocalPoint {
  return typeof v === 'string' && (FOCAL_POINTS as string[]).includes(v)
}

function isZoomDirection(v: unknown): v is ZoomDirection {
  return typeof v === 'string' && (ZOOM_DIRECTIONS as string[]).includes(v)
}

function sanitizeOverlays(raw: unknown, durationSec: number): VideoOverlay[] {
  if (!Array.isArray(raw)) return []
  const out: VideoOverlay[] = []
  for (const item of raw) {
    if (out.length >= MAX_OVERLAYS) break
    if (!item || typeof item !== 'object') continue
    const { text, startSec, endSec } = item as Record<string, unknown>
    if (typeof text !== 'string' || !text.trim()) continue
    if (typeof startSec !== 'number' || !Number.isFinite(startSec)) continue
    if (typeof endSec !== 'number' || !Number.isFinite(endSec)) continue
    const clampedStart = Math.min(Math.max(startSec, 0), durationSec)
    const clampedEnd = Math.min(Math.max(endSec, 0), durationSec)
    if (clampedEnd <= clampedStart) continue
    out.push({
      text: text.trim().slice(0, MAX_OVERLAY_TEXT_LENGTH),
      startSec: clampedStart,
      endSec: clampedEnd,
    })
  }
  return out
}

/**
 * Safely parse the model's storyboard JSON into a `VideoStoryboard`.
 * NEVER throws — malformed, partial, or non-JSON output degrades to
 * `DEFAULT_STORYBOARD` (or a partial fallback per field) rather than
 * breaking video generation. This is the only place Fase B's video
 * pipeline trusts raw model output, so every field is validated
 * independently.
 */
export function parseVideoStoryboard(raw: string, durationSec: number): VideoStoryboard {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripCodeFence(raw))
  } catch {
    return DEFAULT_STORYBOARD
  }
  if (!parsed || typeof parsed !== 'object') return DEFAULT_STORYBOARD

  const obj = parsed as Record<string, unknown>
  return {
    focalPoint: isFocalPoint(obj.focalPoint) ? obj.focalPoint : 'center',
    zoom: isZoomDirection(obj.zoom) ? obj.zoom : 'in',
    overlays: sanitizeOverlays(obj.overlays, durationSec),
  }
}

export interface VideoStoryboardProduct {
  name: string
}

export function buildVideoStoryboardSystemPrompt(product: VideoStoryboardProduct | null): string {
  const parts = [
    'Analizas la idea y el texto de un anuncio para planear un video corto (6 segundos) tipo "Ken Burns" (zoom lento sobre una foto fija, con 1-3 textos animados superpuestos).',
    'Responde ÚNICAMENTE con un JSON válido, sin explicación ni texto adicional, con esta forma exacta:',
    '{"focalPoint": "center|top|bottom|left|right", "zoom": "in|out", "overlays": [{"text": "string corto", "startSec": number, "endSec": number}]}',
    'focalPoint es el punto de la foto donde el zoom debe terminar (según lo que describe la idea).',
    'overlays son como máximo 3 frases muy cortas (un titular y, si cabe, una llamada a la acción), cada una con su ventana de tiempo dentro de 0 y 6 segundos.',
  ]
  if (product) {
    parts.push(`El anuncio es sobre este producto real: "${product.name}".`)
  }
  return parts.join(' ')
}

/**
 * Ask the account's configured provider to plan the video (any provider
 * works — this is a structured-text call, not image generation), then
 * safely parse its JSON into a `VideoStoryboard`.
 */
export async function generateVideoStoryboard(
  config: AiConfig,
  idea: string,
  caption: string,
  product: VideoStoryboardProduct | null,
  durationSec: number,
): Promise<{ storyboard: VideoStoryboard; usage: Awaited<ReturnType<typeof generateReply>>['usage'] }> {
  const result = await generateReply({
    config,
    systemPrompt: buildVideoStoryboardSystemPrompt(product),
    messages: [{ role: 'user', content: `Idea: ${idea}\nTexto del anuncio: ${caption}` }],
  })
  return { storyboard: parseVideoStoryboard(result.text, durationSec), usage: result.usage }
}
