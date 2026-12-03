import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { matchesImageSignature } from '@/lib/payments/image-signature'

const MAX_BYTES = 2 * 1024 * 1024
const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

/**
 * POST /api/payments/qr (admin+, multipart/form-data: `file`, `kind`)
 * Sube la imagen del QR a `chat-media` con service role (el admin ya fue
 * autorizado y la ruta queda dentro de su cuenta). Devuelve `{ path }`.
 */
export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')

    const form = await request.formData().catch(() => null)
    if (!form) return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 })

    const kind = form.get('kind')
    if (kind !== 'yape' && kind !== 'plin') {
      return NextResponse.json({ error: 'El método debe ser Yape o Plin.' }, { status: 400 })
    }
    const file = form.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Falta la imagen del QR.' }, { status: 400 })
    }
    const ext = EXT[file.type]
    if (!ext) {
      return NextResponse.json({ error: 'La imagen debe ser PNG, JPG o WebP.' }, { status: 400 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'La imagen no puede pesar más de 2 MB.' }, { status: 400 })
    }

    // El MIME lo declara el cliente: se verifica también la firma real del archivo.
    const buffer = Buffer.from(await file.arrayBuffer())
    if (!matchesImageSignature(file.type, buffer)) {
      return NextResponse.json({ error: 'La imagen debe ser PNG, JPG o WebP.' }, { status: 400 })
    }

    const path = `account-${accountId}/payment-qr/${kind}-${Date.now()}.${ext}`
    const { error } = await supabaseAdmin()
      .storage.from('chat-media')
      .upload(path, buffer, { contentType: file.type, upsert: false })
    if (error) {
      console.error('[payments/qr POST]', error)
      return NextResponse.json({ error: 'No se pudo subir la imagen del QR.' }, { status: 500 })
    }
    return NextResponse.json({ path })
  } catch (err) {
    return toErrorResponse(err)
  }
}
