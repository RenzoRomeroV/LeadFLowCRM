'use client'

import type { ComponentType } from 'react'
import Link from 'next/link'
import { Bot, Check, ExternalLink, FileCheck, Megaphone, PartyPopper, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  FacebookLogo,
  GoogleCalendarLogo,
  InstagramLogo,
  WhatsAppLogo,
} from '@/components/onboarding/brand-icons'
import type {
  OnboardingAction,
  OnboardingChecklist,
  OnboardingGroup,
  OnboardingStep,
  OnboardingStepId,
} from '@/lib/onboarding/checklist'
import { cn } from '@/lib/utils'

const GROUPS: readonly OnboardingGroup[] = ['essential', 'recommended', 'optional']

/** Brand logos render their own colors; lucide icons are tinted with the primary color. */
const STEP_ICON: Record<OnboardingStepId, { Icon: ComponentType<{ className?: string }>; brand: boolean }> = {
  whatsapp: { Icon: WhatsAppLogo, brand: true },
  payment: { Icon: WhatsAppLogo, brand: true },
  template: { Icon: FileCheck, brand: false },
  google_calendar: { Icon: GoogleCalendarLogo, brand: true },
  facebook: { Icon: FacebookLogo, brand: true },
  instagram: { Icon: InstagramLogo, brand: true },
  ai_agent: { Icon: Bot, brand: false },
  first_post: { Icon: Megaphone, brand: false },
  team: { Icon: Users, brand: false },
}

interface OnboardingChecklistViewProps {
  checklist: OnboardingChecklist
  onAction: (id: OnboardingStepId, action: OnboardingAction) => void
  busyStepId: OnboardingStepId | null
}

export function OnboardingChecklistView({ checklist, onAction, busyStepId }: OnboardingChecklistViewProps) {
  const t = useTranslations('Onboarding')
  const { doneCount, totalCount } = checklist
  const progressLabel = t('progress', { done: doneCount, total: totalCount })
  const percent = totalCount > 0 ? (doneCount / totalCount) * 100 : 0

  return (
    <div className="space-y-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        <div className="mt-4 max-w-md">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">{progressLabel}</p>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={totalCount}
            aria-valuenow={doneCount}
            aria-label={progressLabel}
          >
            <div className="h-full rounded-full bg-status-good" style={{ width: `${percent}%` }} />
          </div>
        </div>
      </div>

      {checklist.allDone ? (
        <div className="flex items-start gap-3 rounded-xl border border-status-good/30 bg-status-good/10 p-4">
          <PartyPopper className="mt-0.5 size-5 shrink-0 text-status-good" aria-hidden />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{t('allDoneTitle')}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{t('allDoneBody')}</p>
          </div>
        </div>
      ) : null}

      {GROUPS.map((group) => {
        const inGroup = checklist.steps.filter((s) => s.group === group)
        if (inGroup.length === 0) return null
        // Dismissed steps go last, keeping the canonical order within each half.
        const ordered = [...inGroup.filter((s) => !s.dismissed), ...inGroup.filter((s) => s.dismissed)]
        return (
          <Card key={group}>
            <CardHeader>
              <CardTitle>
                <h2>{t(`groups.${group}`)}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="divide-y divide-border">
                {ordered.map((step) => (
                  <StepRow
                    key={step.id}
                    step={step}
                    busy={busyStepId === step.id}
                    onAction={onAction}
                  />
                ))}
              </ol>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

function StepRow({
  step,
  busy,
  onAction,
}: {
  step: OnboardingStep
  busy: boolean
  onAction: (id: OnboardingStepId, action: OnboardingAction) => void
}) {
  const t = useTranslations('Onboarding')
  const { Icon, brand } = STEP_ICON[step.id]
  const statusLabel = step.dismissed ? t('dismissedLabel') : step.done ? t('doneLabel') : t('todoLabel')
  const showPrimary = !step.done && !step.dismissed
  // "Ya lo hice" while pending; "Deshacer" only for a manual confirmation.
  // Payment done through a delivered template shows neither: there is
  // nothing to undo.
  const showConfirm = step.canConfirm && !step.dismissed && (!step.done || step.confirmed)
  const showDismiss = step.canDismiss && !step.done && !step.dismissed
  const showRestore = step.dismissed

  const primaryClass = cn(
    buttonVariants({ variant: 'default', size: 'sm' }),
    busy && 'pointer-events-none opacity-50',
  )

  return (
    <li
      data-step-id={step.id}
      // `relative` contiene los textos `sr-only` (posición absoluta) dentro del paso: sin esto
      // escapan del <main> con scroll del layout, estiran el documento y aparece un segundo scroll.
      className={cn('relative flex gap-3 py-4 first:pt-0 last:pb-0', step.dismissed && 'opacity-60')}
    >
      <span className="relative flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
        <Icon className={cn('size-5', !brand && 'text-primary')} />
        {step.done ? (
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-status-good text-white ring-2 ring-card">
            <Check className="size-3" aria-hidden />
          </span>
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        <h3
          className={cn(
            'text-sm font-medium break-words',
            step.done ? 'text-muted-foreground' : 'text-foreground',
          )}
        >
          {t(`steps.${step.id}.title`)}
          <span className="sr-only"> ({statusLabel})</span>
        </h3>
        <p className="mt-0.5 text-xs break-words text-muted-foreground">{t(`steps.${step.id}.description`)}</p>
        {showPrimary || showConfirm || showDismiss || showRestore ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {showPrimary ? (
              step.external ? (
                <a
                  href={step.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={primaryClass}
                  aria-disabled={busy || undefined}
                  tabIndex={busy ? -1 : undefined}
                >
                  {t(`steps.${step.id}.action`)}
                  <ExternalLink aria-hidden />
                  <span className="sr-only"> {t('opensInNewTab')}</span>
                </a>
              ) : (
                <Link
                  href={step.href}
                  className={primaryClass}
                  aria-disabled={busy || undefined}
                  tabIndex={busy ? -1 : undefined}
                >
                  {t(`steps.${step.id}.action`)}
                </Link>
              )
            ) : null}
            {showConfirm ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => onAction(step.id, step.confirmed ? 'unconfirm' : 'confirm')}
              >
                {step.confirmed ? t('unconfirm') : t('confirm')}
              </Button>
            ) : null}
            {showDismiss ? (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onAction(step.id, 'dismiss')}>
                {t('dismiss')}
              </Button>
            ) : null}
            {showRestore ? (
              <Button variant="outline" size="sm" disabled={busy} onClick={() => onAction(step.id, 'restore')}>
                {t('restore')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  )
}
