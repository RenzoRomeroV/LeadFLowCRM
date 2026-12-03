import { describe, expect, it } from 'vitest'
import { defaultConnectMode } from './connect-mode'

describe('defaultConnectMode', () => {
  it('opens on quick for a new account when quick connection is available', () => {
    expect(defaultConnectMode({ hasConfig: false, quickAvailable: true })).toBe('quick')
  })

  it('opens on manual when the account already has a config', () => {
    expect(defaultConnectMode({ hasConfig: true, quickAvailable: true })).toBe('manual')
  })

  it('opens on manual when quick connection is not available', () => {
    expect(defaultConnectMode({ hasConfig: false, quickAvailable: false })).toBe('manual')
    expect(defaultConnectMode({ hasConfig: true, quickAvailable: false })).toBe('manual')
  })
})
