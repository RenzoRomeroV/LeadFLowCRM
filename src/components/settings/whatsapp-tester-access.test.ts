import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..', '..')
const config = readFileSync(join(root, 'src/components/settings/whatsapp-config.tsx'), 'utf8')
const es = JSON.parse(readFileSync(join(root, 'messages/es.json'), 'utf8'))
const en = JSON.parse(readFileSync(join(root, 'messages/en.json'), 'utf8'))

// Until Meta grants Advanced Access for public_profile, Embedded Signup only
// works for people with a role on the app (Evaluador). A client without a
// Meta developer account needs one first — optional help, collapsed.
describe('quick connect: optional "get test access" help', () => {
  it('is a collapsed section in the quick-connect sidebar', () => {
    expect(config).toMatch(/<details[\s\S]*?quickAccessTitle[\s\S]*?<\/details>/)
    expect(config).not.toMatch(/<details[^>]*\bopen\b/)
  })

  it('links to Meta’s developer registration and app dashboard in a new tab', () => {
    expect(config).toContain('https://developers.facebook.com/async/registration')
    expect(config).toContain('https://developers.facebook.com/apps/')
    expect(config.match(/target="_blank"\s+rel="noopener noreferrer"/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
  })

  it('has its texts in Spanish and English', () => {
    const keys = ['quickAccessTitle', 'quickAccessIntro', 'quickAccessStep1', 'quickAccessStep1Link', 'quickAccessStep2', 'quickAccessStep3', 'quickAccessStep3Link', 'quickAccessStep4']
    for (const k of keys) {
      expect(es.Settings.whatsapp[k], `es ${k}`).toBeTruthy()
      expect(en.Settings.whatsapp[k], `en ${k}`).toBeTruthy()
    }
    expect(es.Settings.whatsapp.quickAccessStep4).toContain(es.Settings.whatsapp.oneClickButton)
  })
})
