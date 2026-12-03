'use client'

import { CloudOff } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { EmptyState } from '@/components/dashboard/empty-state'

/** Shown in a card whose data source failed while the rest of the page loaded. */
export function SectionError({ hint }: { hint?: string }) {
  const t = useTranslations('TrackingSolmit')
  return <EmptyState icon={CloudOff} title={t('sectionError')} hint={hint ?? t('sectionErrorHint')} />
}
