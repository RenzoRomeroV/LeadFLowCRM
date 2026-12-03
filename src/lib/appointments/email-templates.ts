/**
 * Plain, self-contained HTML email templates for appointment
 * notifications (RQ2026-1002 Fase C). LeadFlow sends no custom email
 * at all for reschedule/cancel (only Google Calendar's own native
 * attendee invite on creation) — these are new work, not a port.
 */

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatDateTime(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat('es', {
    timeZone: timezone,
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(new Date(iso))
}

function wrapHtml(bodyHtml: string): string {
  return `<div style="font-family:sans-serif;font-size:14px;color:#1a1a1a;line-height:1.5;max-width:480px">${bodyHtml}</div>`
}

export interface RescheduleEmailArgs {
  clientName: string
  oldStartIso: string
  newStartIso: string
  reason: string
  timezone: string
}

export function buildRescheduleEmail(args: RescheduleEmailArgs): { subject: string; html: string } {
  const name = escapeHtml(args.clientName)
  const reason = escapeHtml(args.reason)
  const oldWhen = escapeHtml(formatDateTime(args.oldStartIso, args.timezone))
  const newWhen = escapeHtml(formatDateTime(args.newStartIso, args.timezone))
  return {
    subject: `Tu cita fue reprogramada — ${args.clientName}`,
    html: wrapHtml(
      `<p>Hola ${name},</p>` +
        `<p>Tu cita del <strong>${oldWhen}</strong> fue reprogramada para el <strong>${newWhen}</strong>.</p>` +
        `<p><strong>Motivo:</strong> ${reason}</p>` +
        `<p>Recibirás una nueva invitación de Google Calendar con los detalles actualizados.</p>`,
    ),
  }
}

export interface CancelEmailArgs {
  clientName: string
  startIso: string
  reason: string
  timezone: string
}

export function buildCancelEmail(args: CancelEmailArgs): { subject: string; html: string } {
  const name = escapeHtml(args.clientName)
  const reason = escapeHtml(args.reason)
  const when = escapeHtml(formatDateTime(args.startIso, args.timezone))
  return {
    subject: `Tu cita fue cancelada — ${args.clientName}`,
    html: wrapHtml(
      `<p>Hola ${name},</p>` +
        `<p>Tu cita del <strong>${when}</strong> fue cancelada.</p>` +
        `<p><strong>Motivo:</strong> ${reason}</p>`,
    ),
  }
}

export interface ReminderEmailArgs {
  clientName: string
  startIso: string
  timezone: string
  meetLink: string | null
}

export function buildReminderEmail(args: ReminderEmailArgs): { subject: string; html: string } {
  const name = escapeHtml(args.clientName)
  const when = escapeHtml(formatDateTime(args.startIso, args.timezone))
  const meetSection = args.meetLink
    ? `<p><a href="${escapeHtml(args.meetLink)}">Unirse por Google Meet</a></p>`
    : ''
  return {
    subject: `Recordatorio de tu cita — ${args.clientName}`,
    html: wrapHtml(
      `<p>Hola ${name},</p>` +
        `<p>Te recordamos tu cita el <strong>${when}</strong>.</p>` +
        meetSection,
    ),
  }
}
