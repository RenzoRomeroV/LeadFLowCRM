import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import es from '../../messages/es.json'
import en from '../../messages/en.json'

// Accounts are created by the SuperAdmin and the middleware sends a bare
// /signup (no ?invite=) back to /login. These guards stop the auth screens
// from offering that dead end again, and keep the light form panel readable.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('no dead-end links to public signup', () => {
  it('the /join failure screen never links to a bare /signup', () => {
    const src = read('src/app/join/[token]/page.tsx')
    expect(src).not.toMatch(/href=["']\/signup["']/)
  })

  it('login copy never tells people to sign up again', () => {
    expect(es.LoginPage.linkExpired).not.toMatch(/regístrate/i)
    expect(en.LoginPage.linkExpired).not.toMatch(/sign up/i)
  })
})

describe('light form panel', () => {
  it('.force-light also forces the light native color-scheme (checkboxes, autofill)', () => {
    const css = read('src/app/globals.css')
    const block = css.slice(css.indexOf('.force-light {'), css.indexOf('}', css.indexOf('.force-light {')))
    expect(block).toMatch(/color-scheme:\s*light/)
  })
})
