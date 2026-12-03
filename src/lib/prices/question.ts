import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendText } from '@/lib/flows/meta-send'
import { isWithinCustomerWindow } from '@/lib/payments/window'
import type { PriceConflict, PriceMention, PriceQuestion, PriceSettings } from '@/types'
import { resolveAuditUserId } from '@/lib/api/v1/contacts'
import { MAX_PRICE, normalizeProductName } from './compare'
import { resolvePriceApprovers } from './config'
import { notifyPriceQuestion } from './notify'

const TAG = '[prices]'

export const PRICE_HOLDING_MESSAGE = 'Déjame confirmar el precio actualizado, te respondo en un momento 🙌'
export const PRICE_TIMEOUT_MESSAGE = 'Un asesor te confirma el precio en breve 🙌'

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

function money(n: number): string {
  return `S/ ${fmt(n)}`
}

async function customerLabel(db: SupabaseClient, contactId: string | null): Promise<string> {
  if (!contactId) return 'el cliente'
  try {
    const { data } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
    const c = data as { name?: string | null; phone?: string | null } | null
    return c?.name?.trim() || c?.phone || 'el cliente'
  } catch (err) {
    console.error(`${TAG} contact lookup failed`, err)
    return 'el cliente'
  }
}

async function approvers(db: SupabaseClient, accountId: string): Promise<string[]> {
  try {
    return await resolvePriceApprovers(db, accountId)
  } catch (err) {
    console.error(`${TAG} approvers lookup failed`, err)
    return []
  }
}

async function sendHolding(
  args: { accountId: string; conversationId: string; contactId: string | null; userId: string | null },
  text: string,
): Promise<void> {
  if (!args.contactId || !args.userId) return
  try {
    await engineSendText({
      accountId: args.accountId,
      userId: args.userId,
      conversationId: args.conversationId,
      contactId: args.contactId,
      text,
      aiGenerated: true,
    })
  } catch (err) {
    console.error(`${TAG} customer message failed`, err)
  }
}

/** Emisor de los mensajes del sistema: el dueño de la configuración de WhatsApp. */
export async function systemSender(db: SupabaseClient, accountId: string): Promise<string | null> {
  try {
    return await resolveAuditUserId(db, accountId)
  } catch (err) {
    console.error(`${TAG} sender lookup failed`, err)
    return null
  }
}

/** True si el último mensaje de la conversación es ya el aviso de espera del bot. */
async function lastMessageIsHolding(db: SupabaseClient, conversationId: string): Promise<boolean> {
  try {
    const { data } = await db
      .from('messages')
      .select('sender_type, content_text')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(1)
    const last = ((data ?? []) as { sender_type: string; content_text: string | null }[])[0]
    return last?.sender_type === 'bot' && last.content_text === PRICE_HOLDING_MESSAGE
  } catch {
    return false
  }
}

/** Pausa la IA y, si nadie atiende la conversación, la asigna a `assignTo`. */
async function pauseAndAssign(
  db: SupabaseClient,
  conversationId: string,
  assignTo: string | null,
  force = false,
): Promise<void> {
  try {
    const patch: Record<string, unknown> = { ai_autoreply_disabled: true }
    if (assignTo) {
      if (force) {
        patch.assigned_agent_id = assignTo
      } else {
        const { data: conv } = await db
          .from('conversations')
          .select('assigned_agent_id')
          .eq('id', conversationId)
          .maybeSingle()
        if (!(conv as { assigned_agent_id: string | null } | null)?.assigned_agent_id) {
          patch.assigned_agent_id = assignTo
        }
      }
    }
    const { error } = await db.from('conversations').update(patch).eq('id', conversationId)
    if (error) console.error(`${TAG} conversation update failed`, error)
  } catch (err) {
    console.error(`${TAG} conversation update failed`, err)
  }
}

/**
 * Traspaso a una persona: avisa al cliente, pausa la IA, asigna al primer
 * encargado si nadie atiende y avisa a los encargados. Nunca lanza.
 */
export async function handOffPriceQuestion(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string | null
    productName: string
    /** Quién figura como emisor del mensaje; sin valor se usa el primer encargado. */
    userId?: string | null
  },
): Promise<void> {
  const { accountId, conversationId, contactId, productName } = args
  try {
    const list = await approvers(db, accountId)
    // Si la IA ya está en pausa, una persona ya atiende: no se le escribe al cliente de nuevo.
    let attended = false
    try {
      const { data: conv } = await db
        .from('conversations')
        .select('ai_autoreply_disabled')
        .eq('id', conversationId)
        .maybeSingle()
      const c = conv as { ai_autoreply_disabled: boolean | null } | null
      attended = c?.ai_autoreply_disabled === true
    } catch (err) {
      console.error(`${TAG} conversation lookup failed`, err)
    }
    if (!attended) {
      await sendHolding(
        { accountId, conversationId, contactId, userId: args.userId ?? (await systemSender(db, accountId)) },
        PRICE_TIMEOUT_MESSAGE,
      )
    }
    await pauseAndAssign(db, conversationId, list[0] ?? null)
    const customer = await customerLabel(db, contactId)
    await notifyPriceQuestion(db, {
      accountId,
      conversationId,
      contactId,
      recipients: list,
      title: `💬 ${customer} pregunta el precio de ${productName}`,
      body: 'El bot no pudo confirmarle el precio. Atiéndelo en la conversación.',
    })
  } catch (err) {
    console.error(`${TAG} handOffPriceQuestion failed`, err)
  }
}

type ConflictRow = Pick<PriceConflict, 'id' | 'product_name' | 'mentions'> & {
  product_price: number | string | null
}

async function findOpenConflict(
  db: SupabaseClient,
  accountId: string,
  productName: string,
): Promise<ConflictRow | null> {
  const wanted = normalizeProductName(productName)
  if (!wanted) return null
  const { data, error } = await db
    .from('price_conflicts')
    .select('id, product_name, product_price, mentions')
    .eq('account_id', accountId)
    .eq('status', 'open')
  if (error) {
    console.error(`${TAG} conflict lookup failed`, error)
    return null
  }
  const rows = (data ?? []) as ConflictRow[]
  const exact = rows.find((r) => normalizeProductName(r.product_name) === wanted)
  if (exact) return exact
  // El modelo a veces acorta o alarga el nombre: acepta un único conflicto que lo contenga.
  const loose = rows.filter((r) => {
    const n = normalizeProductName(r.product_name)
    return n.includes(wanted) || wanted.includes(n)
  })
  return loose.length === 1 ? loose[0] : null
}

const SOURCE_LABEL: Record<PriceMention['source'], string> = {
  instructions: 'Instrucciones',
  knowledge: 'Conocimiento',
}

function conflictPrices(c: ConflictRow): number[] {
  const all: number[] = []
  if (c.product_price != null && Number.isFinite(Number(c.product_price))) all.push(Number(c.product_price))
  for (const m of c.mentions ?? []) if (Number.isFinite(Number(m.price))) all.push(Number(m.price))
  return [...new Set(all.map((n) => Math.round(n * 100) / 100))].sort((a, b) => a - b)
}

function conflictBody(c: ConflictRow): string {
  const lines: string[] = []
  if (c.product_price != null) lines.push(`Productos: ${money(Number(c.product_price))}`)
  for (const m of c.mentions ?? []) lines.push(`${SOURCE_LABEL[m.source] ?? m.source}: ${money(Number(m.price))}`)
  return `Precios encontrados: ${lines.join(' · ')}. Elige el correcto o atiende tú la conversación.`
}

/**
 * El bot no puede decir el precio de un producto con conflicto abierto:
 * escala la duda a los encargados (o traspasa la conversación según la
 * configuración). Devuelve false si no hay conflicto abierto para el producto
 * o no se pudo registrar la duda; el llamador traspasa a una persona. Nunca lanza.
 */
export async function askPriceQuestion(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    userId: string
    productName: string
    settings: PriceSettings
  },
): Promise<boolean> {
  const { accountId, conversationId, contactId, userId, settings } = args
  try {
    const conflict = await findOpenConflict(db, accountId, args.productName)
    if (!conflict) return false

    if (settings.conflict_action === 'handoff') {
      await handOffPriceQuestion(db, {
        accountId,
        conversationId,
        contactId,
        productName: conflict.product_name,
        userId,
      })
      return true
    }

    const holding = { accountId, conversationId, contactId, userId }
    const existing = async () => {
      const { data } = await db
        .from('price_questions')
        .select('id, product_name')
        .eq('conversation_id', conversationId)
        .eq('status', 'pending')
        .maybeSingle()
      return (data as { id: string; product_name: string } | null) ?? null
    }
    // Misma duda: solo se repite el aviso de espera. Otro producto: una sola duda
    // pendiente por conversación, así que se traspasa a una persona.
    const reuse = async (): Promise<boolean> => {
      const pend = await existing()
      if (!pend) return false
      if (normalizeProductName(pend.product_name) === normalizeProductName(conflict.product_name)) {
        if (!(await lastMessageIsHolding(db, conversationId))) await sendHolding(holding, PRICE_HOLDING_MESSAGE)
      } else {
        await handOffPriceQuestion(db, {
          accountId,
          conversationId,
          contactId,
          productName: conflict.product_name,
          userId,
        })
      }
      return true
    }

    if (await reuse()) return true

    const minutes = Number(settings.approver_timeout_minutes)
    const wait = Number.isFinite(minutes) && minutes > 0 ? minutes : 10
    const { error } = await db.from('price_questions').insert({
      account_id: accountId,
      conversation_id: conversationId,
      contact_id: contactId,
      conflict_id: conflict.id,
      product_name: conflict.product_name,
      options: conflictPrices(conflict),
      status: 'pending',
      next_check_at: new Date(Date.now() + wait * 60_000).toISOString(),
    })
    if (error) {
      if ((error as { code?: string }).code === '23505' && (await reuse())) return true
      console.error(`${TAG} price question insert failed`, error)
      return false
    }

    await sendHolding(holding, PRICE_HOLDING_MESSAGE)
    const customer = await customerLabel(db, contactId)
    await notifyPriceQuestion(db, {
      accountId,
      conversationId,
      contactId,
      recipients: await approvers(db, accountId),
      title: `💬 ${customer} pregunta el precio de ${conflict.product_name}`,
      body: conflictBody(conflict),
    })
    return true
  } catch (err) {
    console.error(`${TAG} askPriceQuestion failed`, err)
    return false
  }
}

async function canAnswer(db: SupabaseClient, accountId: string, actorUserId: string): Promise<boolean> {
  const { data } = await db
    .from('profiles')
    .select('account_role')
    .eq('account_id', accountId)
    .eq('user_id', actorUserId)
    .maybeSingle()
  const role = (data as { account_role?: string } | null)?.account_role
  if (role === 'owner' || role === 'admin') return true
  if (role !== 'agent') return false
  return (await approvers(db, accountId)).includes(actorUserId)
}

/**
 * Entrega la respuesta al cliente respetando la ventana de 24 h de WhatsApp:
 * texto si está abierta; si no (o si falla), avisa al asignado (o a los
 * encargados) para que le escriba. Nunca envía texto libre fuera de ventana.
 */
async function deliverAnswer(
  db: SupabaseClient,
  q: PriceQuestion,
  text: string,
  actorUserId: string,
): Promise<'sent' | 'notified'> {
  try {
    const { data } = await db
      .from('conversations')
      .select('last_inbound_at, assigned_agent_id')
      .eq('id', q.conversation_id)
      .maybeSingle()
    const conv = data as { last_inbound_at: string | null; assigned_agent_id: string | null } | null
    const windowOpen = isWithinCustomerWindow(conv?.last_inbound_at ?? null, new Date())
    if (windowOpen && q.contact_id) {
      try {
        await engineSendText({
          accountId: q.account_id,
          userId: (await systemSender(db, q.account_id)) ?? actorUserId,
          conversationId: q.conversation_id,
          contactId: q.contact_id,
          text,
          aiGenerated: false,
        })
        return 'sent'
      } catch (err) {
        console.error(`${TAG} answer message failed`, err)
      }
    }
    const customer = await customerLabel(db, q.contact_id)
    const recipients = conv?.assigned_agent_id ? [conv.assigned_agent_id] : await approvers(db, q.account_id)
    await notifyPriceQuestion(db, {
      accountId: q.account_id,
      conversationId: q.conversation_id,
      contactId: q.contact_id,
      recipients: recipients.length > 0 ? recipients : [actorUserId],
      title: windowOpen
        ? `⚠️ No pude enviarle a ${customer} el precio de ${q.product_name}. Escríbele.`
        : `⚠️ No pude avisarle a ${customer} el precio de ${q.product_name}: venció la ventana de 24 h de WhatsApp. Envía una plantilla.`,
      body: text,
    })
    return 'notified'
  } catch (err) {
    console.error(`${TAG} deliverAnswer failed`, err)
    return 'notified'
  }
}

/**
 * Un encargado (o admin) responde la duda con el precio correcto o toma la
 * conversación. La actualización es condicional a `pending`, así una segunda
 * respuesta no reenvía nada.
 */
export async function answerPriceQuestion(
  db: SupabaseClient,
  args: { accountId: string; questionId: string; actorUserId: string; price?: number; takeOver?: boolean },
): Promise<{ ok: true } | { ok: false; error: 'not_found' | 'not_pending' | 'forbidden' | 'invalid_price' }> {
  const { accountId, questionId, actorUserId } = args
  const { data, error } = await db
    .from('price_questions')
    .select('*')
    .eq('id', questionId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) console.error(`${TAG} question lookup failed`, error)
  const q = (data as PriceQuestion | null) ?? null
  if (!q) return { ok: false, error: 'not_found' }

  if (!(await canAnswer(db, accountId, actorUserId))) return { ok: false, error: 'forbidden' }
  if (q.status !== 'pending') return { ok: false, error: 'not_pending' }

  const takeOver = args.takeOver === true
  const price = typeof args.price === 'number' ? Math.round(args.price * 100) / 100 : NaN
  if (!takeOver && !(Number.isFinite(price) && price > 0 && price <= MAX_PRICE)) {
    return { ok: false, error: 'invalid_price' }
  }

  const patch: Record<string, unknown> = takeOver
    ? { status: 'handed_off', answered_by: actorUserId, next_check_at: null, updated_at: new Date().toISOString() }
    : { status: 'answered', answer: price, answered_by: actorUserId, next_check_at: null, updated_at: new Date().toISOString() }
  const { data: updated, error: updateError } = await db
    .from('price_questions')
    .update(patch)
    .eq('id', questionId)
    .eq('account_id', accountId)
    .eq('status', 'pending')
    .select('id')
  if (updateError) {
    console.error(`${TAG} question update failed`, updateError)
    return { ok: false, error: 'not_pending' }
  }
  if (!updated || updated.length === 0) return { ok: false, error: 'not_pending' }

  if (takeOver) {
    await pauseAndAssign(db, q.conversation_id, actorUserId, true)
  } else {
    await deliverAnswer(db, q, `El precio de ${q.product_name} es ${money(price)}.`, actorUserId)
  }
  return { ok: true }
}
