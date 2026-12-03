import { describe, it, expect } from 'vitest'
import { matchesImageSignature } from './image-signature'

const bytes = (...b: number[]) => new Uint8Array(b)
const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0))

const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0)
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)
const WEBP = bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBP'), 0)

describe('matchesImageSignature', () => {
  it('accepts a real PNG, JPEG and WebP under their own MIME type', () => {
    expect(matchesImageSignature('image/png', PNG)).toBe(true)
    expect(matchesImageSignature('image/jpeg', JPEG)).toBe(true)
    expect(matchesImageSignature('image/webp', WEBP)).toBe(true)
  })

  it('rejects content that does not match the declared MIME type', () => {
    expect(matchesImageSignature('image/png', JPEG)).toBe(false)
    expect(matchesImageSignature('image/jpeg', PNG)).toBe(false)
    expect(matchesImageSignature('image/webp', PNG)).toBe(false)
    expect(matchesImageSignature('image/png', bytes(...ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')))).toBe(false)
  })

  it('rejects a RIFF container that is not WebP, short files and unknown types', () => {
    expect(matchesImageSignature('image/webp', bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE')))).toBe(false)
    expect(matchesImageSignature('image/png', bytes(0x89, 0x50))).toBe(false)
    expect(matchesImageSignature('image/gif', bytes(...ascii('GIF89a')))).toBe(false)
    expect(matchesImageSignature('image/png', new Uint8Array(0))).toBe(false)
  })
})
