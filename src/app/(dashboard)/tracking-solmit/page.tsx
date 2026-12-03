'use client'

import { TrackingSolmitView } from '@/components/tracking-solmit/tracking-solmit-view'

/**
 * Tracking Solmit — traffic of solmitsac.net (GA4) next to the bot leads
 * it brought into the CRM. Visible only to the account's designated Leads
 * Web user; the API enforces the same gate (403 for anyone else).
 */
export default function TrackingSolmitPage() {
  return <TrackingSolmitView />
}
