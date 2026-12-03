import { describe, it, expect } from 'vitest'
import { ACCOUNT_ROLES } from '@/lib/auth/roles'
import { dashboardSetupMode, showOnboardingNav, welcomeStepsCard } from './nav'

describe('showOnboardingNav', () => {
  it('shows for owner and admin', () => {
    expect(showOnboardingNav('owner')).toBe(true)
    expect(showOnboardingNav('admin')).toBe(true)
  })
  it('hides for agent, viewer and null', () => {
    expect(showOnboardingNav('agent')).toBe(false)
    expect(showOnboardingNav('viewer')).toBe(false)
    expect(showOnboardingNav(null)).toBe(false)
  })
  it('covers every real account role', () => {
    const shown = ACCOUNT_ROLES.filter((r) => showOnboardingNav(r))
    expect(shown.sort()).toEqual(['admin', 'owner'])
  })
})

describe('dashboardSetupMode', () => {
  it('keeps the welcome view whenever setup is needed', () => {
    expect(dashboardSetupMode({ needsSetup: true, isAdmin: true, pendingCount: 3 })).toBe('welcome')
    expect(dashboardSetupMode({ needsSetup: true, isAdmin: false, pendingCount: null })).toBe('welcome')
  })
  it('shows the banner for admins with pending steps', () => {
    expect(dashboardSetupMode({ needsSetup: false, isAdmin: true, pendingCount: 2 })).toBe('banner')
  })
  it('shows nothing otherwise', () => {
    expect(dashboardSetupMode({ needsSetup: false, isAdmin: true, pendingCount: 0 })).toBe('none')
    expect(dashboardSetupMode({ needsSetup: false, isAdmin: false, pendingCount: 5 })).toBe('none')
    expect(dashboardSetupMode({ needsSetup: false, isAdmin: true, pendingCount: null })).toBe('none')
  })
})

describe('welcomeStepsCard', () => {
  const checklist = { steps: [], pendingCount: 1, doneCount: 0, totalCount: 1, allDone: false }
  it('shows the card when the checklist is present', () => {
    expect(welcomeStepsCard({ checklist, loading: false, error: false })).toBe('card')
    expect(welcomeStepsCard({ checklist, loading: false, error: true })).toBe('card')
  })
  it('shows nothing when everything is done', () => {
    const done = { ...checklist, pendingCount: 0, doneCount: 1, allDone: true }
    expect(welcomeStepsCard({ checklist: done, loading: false, error: false })).toBe('none')
  })
  it('falls back when the request failed', () => {
    expect(welcomeStepsCard({ checklist: null, loading: false, error: true })).toBe('fallback')
    expect(welcomeStepsCard({ checklist: null, loading: true, error: true })).toBe('fallback')
  })
  it('loads only while loading without a checklist', () => {
    expect(welcomeStepsCard({ checklist: null, loading: true, error: false })).toBe('loading')
  })
  it('falls back when idle with no checklist and no error', () => {
    expect(welcomeStepsCard({ checklist: null, loading: false, error: false })).toBe('fallback')
  })
})
