/** Captador de Clientes results: the WhatsApp funnel and the call list. */
export interface ResultRow {
  status: string
  route: string
  call_status: string | null
  sent_at: string | null
}

export interface ResultsSummary {
  sent: number
  replied: number
  interested: number
  notInterested: number
  failed: number
  pendingApproval: number
  approved: number
  calls: { pending: number; noAnswer: number; interested: number; notInterested: number; callBack: number }
}

const ANSWERED = ['replied', 'interested', 'not_interested']

export function summarizeResults(rows: ResultRow[]): ResultsSummary {
  const out: ResultsSummary = {
    sent: 0,
    replied: 0,
    interested: 0,
    notInterested: 0,
    failed: 0,
    pendingApproval: 0,
    approved: 0,
    calls: { pending: 0, noAnswer: 0, interested: 0, notInterested: 0, callBack: 0 },
  }
  for (const r of rows) {
    if (r.sent_at) {
      out.sent++
      if (ANSWERED.includes(r.status)) out.replied++
    }
    if (r.status === 'interested') out.interested++
    if (r.status === 'not_interested') out.notInterested++
    if (r.status === 'failed') out.failed++
    if (r.route === 'whatsapp' && r.status === 'new') out.pendingApproval++
    if (r.status === 'approved' || r.status === 'queued') out.approved++
    switch (r.call_status) {
      case 'pending':
        out.calls.pending++
        break
      case 'no_answer':
        out.calls.noAnswer++
        break
      case 'interested':
        out.calls.interested++
        break
      case 'not_interested':
        out.calls.notInterested++
        break
      case 'call_back':
        out.calls.callBack++
        break
    }
  }
  return out
}
