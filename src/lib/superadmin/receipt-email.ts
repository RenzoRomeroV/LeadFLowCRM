/**
 * Plain, self-contained HTML receipt email for the SuperAdmin Consumo
 * module's "Recibo" action (RQ2026-1003 Fase C) — informational only,
 * never a real charge (confirmed with the user: margin is reported,
 * never auto-billed). Mirrors the escapeHtml/wrapHtml style already
 * established in src/lib/appointments/email-templates.ts.
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function wrapHtml(bodyHtml: string): string {
  return `<div style="font-family:sans-serif;font-size:14px;color:#1a1a1a;line-height:1.5;max-width:480px">${bodyHtml}</div>`
}

function penRow(label: string, value: number): string {
  return `<tr><td style="padding:4px 0;color:#555">${escapeHtml(label)}</td><td style="padding:4px 0;text-align:right">S/ ${value.toFixed(2)}</td></tr>`
}

export interface ReceiptEmailArgs {
  accountName: string
  chatCostPen: number
  captionCostPen: number
  videoCostPen: number
  imageCostPen: number
  totalCostPen: number
  monthlyFeePen: number
}

export function buildReceiptEmail(args: ReceiptEmailArgs): { subject: string; html: string } {
  const name = escapeHtml(args.accountName)
  const html = wrapHtml(`
    <p>Hola,</p>
    <p>Este es el resumen de consumo de IA de <strong>${name}</strong> para el periodo actual.</p>
    <table style="width:100%;border-collapse:collapse">
      ${penRow('Chat / respuestas automáticas', args.chatCostPen)}
      ${penRow('Textos de anuncios', args.captionCostPen)}
      ${penRow('Guion de video', args.videoCostPen)}
      ${penRow('Imágenes generadas', args.imageCostPen)}
      <tr><td colspan="2"><hr style="border:none;border-top:1px solid #ddd;margin:6px 0"></td></tr>
      ${penRow('Total', args.totalCostPen)}
      ${penRow('Cuota del plan', args.monthlyFeePen)}
    </table>
    <p style="color:#888;font-size:12px">Este resumen es informativo — no representa un cobro.</p>
  `)
  return { subject: `Resumen de consumo de IA — ${args.accountName}`, html }
}
