'use client'

import { useCallback, useState } from 'react'
import { AlertCircle, Lock } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { OnboardingChecklistView } from '@/components/onboarding/onboarding-checklist'
import { Skeleton } from '@/components/dashboard/skeleton'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/use-auth'
import { useOnboarding } from '@/hooks/use-onboarding'
import type { OnboardingAction, OnboardingStepId } from '@/lib/onboarding/checklist'
import { showOnboardingNav } from '@/lib/onboarding/nav'

export default function PrimerosPasosPage() {
  const t = useTranslations('Onboarding')
  const { accountRole, profileLoading } = useAuth()
  const allowed = showOnboardingNav(accountRole)
  // Non-admins never fetch: the hook stays idle with `enabled = false`.
  const { checklist, loading, error, reload, act } = useOnboarding(allowed)
  const [busyStepId, setBusyStepId] = useState<OnboardingStepId | null>(null)
  const [retrying, setRetrying] = useState(false)

  const handleAction = useCallback(
    async (id: OnboardingStepId, action: OnboardingAction) => {
      setBusyStepId(id)
      const ok = await act(id, action)
      setBusyStepId(null)
      if (!ok) toast.error(t('actionError'))
    },
    [act, t],
  )

  const handleRetry = useCallback(async () => {
    setRetrying(true)
    await reload()
    setRetrying(false)
  }, [reload])

  if (profileLoading) return <ChecklistSkeleton />

  if (!allowed) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-10 text-center">
        <Lock className="size-6 text-muted-foreground" aria-hidden />
        <p className="max-w-sm text-sm text-muted-foreground">{t('adminOnly')}</p>
      </div>
    )
  }

  const retryButton = (
    <Button variant="outline" size="sm" disabled={retrying} onClick={handleRetry}>
      {t('retry')}
    </Button>
  )

  if (!checklist) {
    if (loading) return <ChecklistSkeleton />
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="text-sm text-destructive">{t('loadError')}</p>
        {retryButton}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {error ? (
        // A background refresh failed; keep the last checklist on screen.
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden />
          <p className="min-w-0 flex-1 text-sm text-destructive">{t('loadError')}</p>
          {retryButton}
        </div>
      ) : null}
      <OnboardingChecklistView checklist={checklist} onAction={handleAction} busyStepId={busyStepId} />
    </div>
  )
}

function ChecklistSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div>
        <Skeleton className="h-7 w-48" />
        <Skeleton className="mt-2 h-4 w-full max-w-sm" />
        <Skeleton className="mt-4 h-1.5 w-full max-w-md" />
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="space-y-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <Skeleton className="h-5 w-32" />
          {[0, 1, 2].map((j) => (
            <div key={j} className="flex gap-3">
              <Skeleton className="size-10 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
