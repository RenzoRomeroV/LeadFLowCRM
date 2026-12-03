import { describe, expect, it } from 'vitest'
import { isUnsupportedMessageText } from './unsupported-message'

// The webhook stores what WhatsApp couldn't represent (poll, view-once photo,
// location from an old build…) as "[Unsupported message type: <type> — <why>]".
// The UI swaps that raw English placeholder for a friendly, translated label.
describe('isUnsupportedMessageText', () => {
  it('recognizes the placeholder with and without the reason', () => {
    expect(isUnsupportedMessageText('[Unsupported message type: unsupported]')).toBe(true)
    expect(
      isUnsupportedMessageText(
        '[Unsupported message type: unsupported — Message type is currently not supported.]',
      ),
    ).toBe(true)
    expect(isUnsupportedMessageText('[Unsupported message type: button]')).toBe(true)
  })

  it('leaves real customer text alone', () => {
    expect(isUnsupportedMessageText('Hola! Te compartimos esta imagen')).toBe(false)
    expect(isUnsupportedMessageText('Unsupported message type: no brackets')).toBe(false)
    expect(isUnsupportedMessageText('')).toBe(false)
    expect(isUnsupportedMessageText(null)).toBe(false)
  })
})
