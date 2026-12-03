'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import type { OnboardingChecklist } from '@/lib/onboarding/checklist'
import { cn } from '@/lib/utils'

export function SetupInboxPreview() {
  const t = useTranslations('Dashboard.overview.setup')
  return (
    <Card className="justify-center">
      <CardContent className="py-8 text-center">
        <p className="text-sm font-semibold text-foreground">{t('previewTitle')}</p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{t('previewHint')}</p>
        <Link href="/inbox" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'mt-4')}>
          {t('previewAction')}
        </Link>
      </CardContent>
    </Card>
  )
}

/** Tarjeta mínima cuando no se pudo leer el estado: solo el atajo a Primeros pasos. */
export function SetupChecklistFallback() {
  const t = useTranslations('Dashboard.overview.setup')
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <Link href="/primeros-pasos" className={buttonVariants({ size: 'sm' })}>
          {t('seeAll')}
        </Link>
      </CardContent>
    </Card>
  )
}

/** Resumen compacto de "Primeros pasos" con atajo a la página completa. */
export function SetupChecklist({ checklist }: { checklist: OnboardingChecklist }) {
  const t = useTranslations('Dashboard.overview.setup')
  const tStep = useTranslations('Onboarding.steps')
  const { doneCount, totalCount } = checklist
  const next = checklist.steps.find(
    (s) => s.group !== 'optional' && !s.done && !s.dismissed,
  )
  const progress = t('progress', { done: doneCount, total: totalCount })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{progress}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={totalCount}
          aria-valuenow={doneCount}
          aria-label={progress}
        >
          <div
            className="h-full rounded-full bg-status-good"
            style={{ width: `${totalCount > 0 ? (doneCount / totalCount) * 100 : 0}%` }}
          />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          {next ? (
            <p className="min-w-0 text-sm text-foreground">
              {t('nextStep', { step: tStep(`${next.id}.title`) })}
            </p>
          ) : (
            <span />
          )}
          <Link href="/primeros-pasos" className={cn(buttonVariants({ size: 'sm' }), 'shrink-0')}>
            {t('seeAll')}
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
