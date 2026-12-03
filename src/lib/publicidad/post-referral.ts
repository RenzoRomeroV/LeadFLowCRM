/**
 * Organic-post attribution: a lead who taps a post's "Escríbenos por
 * WhatsApp" link (or mentions its code from Instagram) arrives with the
 * post's reference code in their first message (see whatsapp-link.ts).
 * The webhook records it in ad_attributions — next to the Click-to-WhatsApp
 * ad clicks, so Rendimiento shows it too — and the chatbot gets that
 * context (loadAdContextText) when it replies.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { AdAttributionInsert } from '@/lib/whatsapp/ad-referral'
import { extractRefCode } from './whatsapp-link'
import { matchBoostedPost, postAdKey } from './boost'

const BODY_MAX = 500
/** An ad's context stops steering replies after this long. */
const CONTEXT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

/** Best effort: null when there is no code, no such post, or anything fails. */
export async function attributePostReferral(
  db: SupabaseClient,
  ctx: { accountId: string; contactId: string; conversationId: string; text: string | null | undefined },
): Promise<AdAttributionInsert | null> {
  const code = extractRefCode(ctx.text)
  if (!code) return null
  try {
    const { data: post } = await db
      .from('social_posts')
      .select('id, product_id, body')
      .eq('account_id', ctx.accountId)
      .eq('ref_code', code)
      .maybeSingle()
    if (!post) return null
    const { product_id: productId, body } = post as { product_id: string | null; body: string | null }

    let productName: string | null = null
    if (productId) {
      const { data: product } = await db
        .from('products')
        .select('name')
        .eq('account_id', ctx.accountId)
        .eq('id', productId)
        .maybeSingle()
      productName = (product as { name?: string } | null)?.name ?? null
    }

    const row: AdAttributionInsert = {
      account_id: ctx.accountId,
      contact_id: ctx.contactId,
      conversation_id: ctx.conversationId,
      ad_id: `post:${code}`,
      headline: productName ? `Publicación: ${productName}` : 'Publicación',
      body: body ? body.slice(0, BODY_MAX) : null,
      source_url: null,
      // Facebook: the wa.me link wrote the message for them. Instagram: they
      // typed the code. (Rows before 2026-12-03 say organic_post.)
      media_type: /vi su publicaci[oó]n/i.test(ctx.text ?? '') ? 'organic_facebook' : 'organic_instagram',
      ctwa_clid: null,
    }
    const { error } = await db.from('ad_attributions').insert(row)
    if (error) {
      console.error('[post referral] ad_attributions insert failed:', error.message)
      return null
    }
    return row
  } catch (err) {
    console.error('[post referral] failed:', err)
    return null
  }
}

/** How many recent posts a boosted ad is matched against. */
const BOOST_MATCH_POSTS = 300

/**
 * A "Click to WhatsApp" ad that is one of our boosted posts (boosted on
 * Facebook with "Promocionar") is filed under that post's key, so the
 * post's spend, leads and sales add up in Rendimiento. Any other ad is
 * returned unchanged. Best effort: never throws.
 */
export async function linkAdToPost(db: SupabaseClient, row: AdAttributionInsert): Promise<AdAttributionInsert> {
  if (row.media_type === 'prospecting' || row.ad_id.startsWith('post')) return row
  if (!row.body && !row.headline) return row
  try {
    const { data: posts } = await db
      .from('social_posts')
      .select('id, ref_code, body, product_id')
      .eq('account_id', row.account_id)
      .order('created_at', { ascending: false })
      .limit(BOOST_MATCH_POSTS)
    const post = matchBoostedPost(
      { body: row.body, headline: row.headline },
      (posts ?? []) as { id: string; ref_code: string | null; body: string | null; product_id: string | null }[],
    )
    if (!post) return row

    let productName: string | null = null
    if (post.product_id) {
      const { data: product } = await db
        .from('products')
        .select('name')
        .eq('account_id', row.account_id)
        .eq('id', post.product_id)
        .maybeSingle()
      productName = (product as { name?: string } | null)?.name ?? null
    }
    return {
      ...row,
      ad_id: postAdKey(post),
      headline: productName ? `Publicación promocionada: ${productName}` : 'Publicación promocionada',
    }
  } catch (err) {
    console.error('[boosted post] match failed:', err)
    return row
  }
}

export function adContextPromptText(a: {
  headline: string | null
  body: string | null
  media_type?: string | null
}): string | undefined {
  const headline = a.headline?.trim()
  const body = a.body?.trim()
  if (!headline && !body) return undefined
  if (a.media_type === 'prospecting') {
    // Captador de Clientes: the business wrote first; the goal is a demo.
    return (
      'Origen del contacto: es un prospecto; el negocio le escribió primero con una campaña de prospección' +
      (headline ? ` («${headline}»)` : '') +
      (body ? `. Mensaje que recibió: «${body.slice(0, 300)}»` : '') +
      '. Objetivo: entender cómo atiende hoy a sus clientes, mostrar un ejemplo concreto y proponer agendar una demo de 15 minutos. No insistas si no está interesado.'
    )
  }
  return (
    'Origen del cliente: llegó a esta conversación desde una publicidad del negocio' +
    (headline ? ` («${headline}»)` : '') +
    (body ? `. Texto de la publicidad: «${body.slice(0, 300)}»` : '') +
    '. Ten en cuenta ese producto u oferta al responder, sin inventar datos que no estén en el contexto.'
  )
}

/** The most recent ad/post the conversation came from (last 30 days). */
export async function loadAdContextText(db: SupabaseClient, conversationId: string): Promise<string | undefined> {
  try {
    const { data } = await db
      .from('ad_attributions')
      .select('headline, body, media_type')
      .eq('conversation_id', conversationId)
      .gte('captured_at', new Date(Date.now() - CONTEXT_MAX_AGE_MS).toISOString())
      .order('captured_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    return data
      ? adContextPromptText(data as { headline: string | null; body: string | null; media_type: string | null })
      : undefined
  } catch (err) {
    console.error('[ad context] failed:', err)
    return undefined
  }
}
