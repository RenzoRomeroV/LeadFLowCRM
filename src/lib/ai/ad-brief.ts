/**
 * The ad "brief" the AI designer fills in with the user (see
 * docs/superpowers/specs/2026-12-01-disenador-ia-publicidad-design.md),
 * and the deterministic art-direction prompt built from it for the
 * image model. Pure: safe to import from client and server.
 */

export type AdLayout = 'headline_icons' | 'benefits_side' | 'question_problem' | 'free'
export type AdFormat = 'square' | 'portrait'
export type ReferenceRole = 'logo' | 'product' | 'style' | 'person'

export const AD_LAYOUTS: readonly AdLayout[] = ['headline_icons', 'benefits_side', 'question_problem', 'free']
export const AD_FORMATS: readonly AdFormat[] = ['square', 'portrait']
export const REFERENCE_ROLES: readonly ReferenceRole[] = ['logo', 'product', 'style', 'person']
export const MAX_REFERENCES = 3
export const MAX_BENEFITS = 8

/** "Bot 24/7" + optional "Responde, guía y cierra ventas automáticamente". */
export interface AdBenefit {
  title: string
  detail: string
}

// Sharper than the 1080px Facebook/Instagram feed (1024px looked
// pixelated after their upscale + recompression). OpenAI: multiples of
// 16; above 2560x1440 total pixels is "experimental" — both stay below.
export const AD_FORMAT_SIZE: Record<AdFormat, string> = { square: '1536x1536', portrait: '1536x1920' }

export interface AdBrief {
  title: string
  /** Word(s) of the title shown in the accent color. */
  highlight: string
  subtitle: string
  /** Short line next to the logo ("Plataforma de ..."). */
  tagline: string
  benefits: AdBenefit[]
  /** Closing band: a call to action ("Demo gratis por 30 días · WhatsApp
   *  ...") or a closing line ("LeadFlow CRM | Tu WhatsApp más seguro"). */
  cta: string
  layout: AdLayout
  format: AdFormat
  /** Art direction of the photo: who, where, framing, light. */
  scene: string
  palette: string
}

export interface AdReference {
  /** Storage path in the `ad-media` bucket. */
  path: string
  role: ReferenceRole
}

// Generous caps (abuse guard, not editorial limits): the user's own text
// must reach the image whole — a 200-char subtitle cap once printed
// "...mejorar la a" on a published ad. Short copy is the designer's job.
const LIMITS = {
  title: 160,
  highlight: 80,
  subtitle: 500,
  tagline: 160,
  benefit: 80,
  benefitDetail: 200,
  cta: 200,
  scene: 1200,
  palette: 200,
}

function benefit(raw: unknown): AdBenefit | null {
  if (typeof raw === 'string') return raw.trim() ? { title: text(raw, LIMITS.benefit), detail: '' } : null
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const title = text(o.title, LIMITS.benefit)
  return title ? { title, detail: text(o.detail, LIMITS.benefitDetail) } : null
}

export function emptyBrief(): AdBrief {
  return {
    title: '',
    highlight: '',
    subtitle: '',
    tagline: '',
    benefits: [],
    cta: '',
    layout: 'headline_icons',
    format: 'square',
    scene: '',
    palette: '',
  }
}

/** Trimmed string; past `max`, cut at the last word boundary (never mid-word). */
function text(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  const s = v.trim()
  if (s.length <= max) return s
  const cut = s.slice(0, max + 1)
  const space = cut.lastIndexOf(' ')
  return (space > 0 ? cut.slice(0, space) : s.slice(0, max)).replace(/[\s,;:]+$/, '')
}

/** Untrusted input (model output, request body) → a valid brief. Never throws. */
export function sanitizeBrief(raw: unknown): AdBrief {
  const base = emptyBrief()
  if (!raw || typeof raw !== 'object') return base
  const o = raw as Record<string, unknown>
  const benefits = Array.isArray(o.benefits)
    ? o.benefits.map(benefit).filter((b): b is AdBenefit => b !== null).slice(0, MAX_BENEFITS)
    : []
  return {
    title: text(o.title, LIMITS.title),
    highlight: text(o.highlight, LIMITS.highlight),
    subtitle: text(o.subtitle, LIMITS.subtitle),
    tagline: text(o.tagline, LIMITS.tagline),
    benefits,
    cta: text(o.cta, LIMITS.cta),
    layout: AD_LAYOUTS.includes(o.layout as AdLayout) ? (o.layout as AdLayout) : base.layout,
    format: AD_FORMATS.includes(o.format as AdFormat) ? (o.format as AdFormat) : base.format,
    scene: text(o.scene, LIMITS.scene),
    palette: text(o.palette, LIMITS.palette),
  }
}

/** Request body → this account's own reference images only (max 3).
 *  Uploads live under "account-<id>/" (see buildMediaPath). */
export function sanitizeReferences(raw: unknown, accountId: string): AdReference[] {
  if (!Array.isArray(raw)) return []
  const prefix = `account-${accountId}/`
  const out: AdReference[] = []
  for (const r of raw) {
    if (out.length >= MAX_REFERENCES) break
    if (!r || typeof r !== 'object') continue
    const { path, role } = r as Record<string, unknown>
    if (typeof path !== 'string' || !path.startsWith(prefix) || path.includes('..')) continue
    if (!REFERENCE_ROLES.includes(role as ReferenceRole)) continue
    out.push({ path, role: role as ReferenceRole })
  }
  return out
}

export function briefHasTexts(b: AdBrief): boolean {
  return Boolean(b.title || b.subtitle || b.tagline || b.cta || b.benefits.length)
}

/** Minimum to generate: a scene, plus a title unless the layout is free. */
export function briefReady(b: AdBrief): boolean {
  if (!b.scene.trim()) return false
  return b.layout === 'free' || Boolean(b.title.trim())
}

const LAYOUT_DIRECTION: Record<AdLayout, string> = {
  headline_icons:
    'Composición: franja superior con el logo y, a su derecha separada por una línea vertical fina, la frase junto al logo. La persona de la escena ocupa el lado izquierdo. A la derecha, el título grande en dos o tres líneas con tipografía sans-serif gruesa, un subrayado curvo de acento y debajo el subtítulo en cursiva con una barra vertical de acento a su izquierda. En la parte inferior, una tarjeta blanca horizontal con esquinas redondeadas y sombra suave que muestra los beneficios en columnas, cada uno con un ícono lineal del color de marca arriba y su texto debajo, separados por líneas verticales finas. Una curva decorativa con degradado del color de marca en la esquina inferior.',
  benefits_side:
    'Composición: logo y frase junto al logo arriba a la izquierda. Título grande arriba a la derecha con un ícono relacionado. La persona de la escena a la izquierda. A la derecha, una lista vertical de beneficios en píldoras blancas redondeadas, cada una con un ícono blanco dentro de un círculo o cuadrado del color de marca. Abajo, una barra ancha redondeada del color de marca con la llamada a la acción en letras grandes.',
  question_problem:
    'Composición: el título es una pregunta provocadora arriba a la derecha, con palabras clave resaltadas en recuadros o color de acento. La persona de la escena aparece pensativa frente al problema (por ejemplo, pilas de papeles con notas adhesivas). Debajo del subtítulo, una lista vertical de soluciones en tarjetas con ícono. Abajo, una franja oscura redondeada con el logo y la frase de cierre.',
  free: 'Composición libre: organiza los elementos con criterio de diseñador gráfico según la escena y los textos.',
}

const ROLE_DIRECTION: Record<ReferenceRole, string> = {
  logo: 'es el logo de la marca: colócalo exactamente como es, sin redibujarlo, deformarlo ni cambiar sus colores ni sus letras',
  product: 'es el producto real (o la pantalla real del sistema): muéstralo fielmente en la escena, por ejemplo en la pantalla de la laptop o en primer plano',
  style: 'es una referencia de estilo: toma solo su estilo visual, paleta y composición; no copies sus textos, su logo ni sus personas',
  person: 'muestra a esta persona o este lugar en la escena, manteniendo su apariencia',
}

const FORMAT_DIRECTION: Record<AdFormat, string> = {
  square: 'formato cuadrado 1:1 para feed de Facebook e Instagram',
  portrait: 'formato vertical 4:5 para feed de Instagram',
}

export interface ArtDirectionProduct {
  name: string
  description: string | null
}

/**
 * The prompt a senior graphic designer would write for the image model.
 * Texts go in quotes and must be copied exactly; attached images are
 * referred to by their upload order ("Imagen 1" = first reference).
 */
export function buildArtDirectionPrompt(
  brief: AdBrief,
  referenceRoles: ReferenceRole[],
  product: ArtDirectionProduct | null,
): string {
  const parts: string[] = [
    `Diseña un anuncio publicitario profesional para redes sociales en ${FORMAT_DIRECTION[brief.format]}, con la calidad de un diseñador gráfico senior: jerarquía tipográfica clara, márgenes generosos, alineación limpia, buen contraste y textos perfectamente legibles en el celular.`,
  ]
  if (product) {
    parts.push(
      `El anuncio es del producto "${product.name}"${product.description ? ` (${product.description})` : ''}.`,
    )
  }
  if (brief.scene) {
    parts.push(
      `Escena fotográfica: ${brief.scene}. Fotografía realista de estilo publicitario, iluminación natural suave, profundidad de campo y personas con expresiones naturales.`,
    )
  }

  if (brief.palette) parts.push(`Paleta de colores: ${brief.palette}.`)
  else if (referenceRoles.includes('logo')) parts.push('Usa como paleta los colores del logo adjunto.')

  const hasTexts = briefHasTexts(brief)
  if (hasTexts) {
    parts.push(LAYOUT_DIRECTION[brief.layout])
    if (brief.benefits.some((b) => b.detail)) {
      const cols = Math.min(4, Math.ceil(brief.benefits.length / (brief.benefits.length > 4 ? 2 : 1)))
      parts.push(
        `Muestra los beneficios como tarjetas blancas redondeadas con sombra suave en una grilla de ${cols} columnas: cada tarjeta con un ícono a color a la izquierda, el título en negrita y debajo su descripción en letra más pequeña.`,
      )
    }
    if (brief.cta) {
      parts.push(
        'Banda final: una franja ancha y redondeada al pie del anuncio, del color principal de la marca, con su texto en letras grandes y claras.',
      )
    }
    const lines: string[] = []
    if (brief.title) {
      lines.push(
        `Título: "${brief.title}"` +
          (brief.highlight ? ` (resalta "${brief.highlight}" en el color de acento de la marca)` : ''),
      )
    }
    if (brief.subtitle) lines.push(`Subtítulo: "${brief.subtitle}"`)
    if (brief.tagline) lines.push(`Junto al logo: "${brief.tagline}"`)
    if (brief.benefits.length) {
      const list = brief.benefits
        .map((b) => (b.detail ? `"${b.title}" con la descripción "${b.detail}"` : `"${b.title}"`))
        .join(', ')
      lines.push(`Beneficios, cada uno con un ícono simple y coherente: ${list}`)
    }
    if (brief.cta) lines.push(`Banda final: "${brief.cta}"`)
    parts.push(
      `Escribe EXACTAMENTE estos textos, en español, con la misma ortografía, tildes y mayúsculas, revisando cada letra: ${lines.join('; ')}.`,
    )
    parts.push('No agregues ningún otro texto, número, precio, marca de agua ni logo que no esté en esta lista.')
  } else {
    parts.push(
      `Muy importante: no incluyas, renderices ni dibujes ningún texto, números o precios dentro de la imagen${
        referenceRoles.includes('logo') ? ', aparte del logo adjunto' : ''
      }.`,
    )
  }

  referenceRoles.forEach((role, i) => {
    parts.push(`Imagen ${i + 1} adjunta: ${ROLE_DIRECTION[role]}.`)
  })

  return parts.join(' ')
}
