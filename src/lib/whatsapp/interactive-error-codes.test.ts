import { describe, expect, it } from 'vitest'
import es from '../../../messages/es.json'
import en from '../../../messages/en.json'
import { INTERACTIVE_ERROR_CODES, validateInteractivePayload } from './interactive'

// The builder showed the validator's English text ("Interactive message body
// text is required.", "Every list row needs a title.") to Spanish users.
// Every failure now carries a code (+ params) the UI translates.
describe('interactive validation error codes', () => {
  it('a missing body fails with code bodyRequired', () => {
    const r = validateInteractivePayload({ kind: 'buttons', body: '', buttons: [{ id: 'a', title: 'A' }] })
    expect(r).toMatchObject({ ok: false, code: 'bodyRequired' })
  })

  it('a list row without a title fails with code rowTitleRequired', () => {
    const r = validateInteractivePayload({
      kind: 'list',
      body: 'Hola',
      button_label: 'Menú',
      sections: [{ rows: [{ id: 'r1', title: '' }] }],
    })
    expect(r).toMatchObject({ ok: false, code: 'rowTitleRequired' })
  })

  it('limit errors carry the limit as a param', () => {
    const r = validateInteractivePayload({ kind: 'buttons', body: 'x'.repeat(2000), buttons: [] })
    expect(r).toMatchObject({ ok: false, code: 'bodyTooLong', params: { max: 1024 } })
  })

  it('every code has a Spanish and an English message', () => {
    const esErr = (es as unknown as { Interactive: { errors: Record<string, string> } }).Interactive.errors
    const enErr = (en as unknown as { Interactive: { errors: Record<string, string> } }).Interactive.errors
    for (const code of INTERACTIVE_ERROR_CODES) {
      expect(esErr?.[code], `es Interactive.errors.${code}`).toBeTruthy()
      expect(enErr?.[code], `en Interactive.errors.${code}`).toBeTruthy()
    }
  })

  it('Spanish messages are actually Spanish for the two reported cases', () => {
    const esErr = (es as unknown as { Interactive: { errors: Record<string, string> } }).Interactive.errors
    expect(esErr.bodyRequired).toMatch(/cuerpo/i)
    expect(esErr.rowTitleRequired).toMatch(/fila/i)
  })
})
