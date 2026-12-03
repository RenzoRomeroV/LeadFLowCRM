import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Generating with AI costs money on the account's OpenAI key: the user
// confirms (and picks a quality) before every generation.
const wizard = readFileSync(join(__dirname, 'create-post-wizard.tsx'), 'utf8')
const dialog = readFileSync(join(__dirname, 'ai-cost-dialog.tsx'), 'utf8')
const designer = readFileSync(join(__dirname, 'ad-designer-dialog.tsx'), 'utf8')

describe('AI cost warning before generating', () => {
  it('nothing is generated straight from a button click', () => {
    expect(wizard).not.toMatch(/onClick=\{\(\) => void onGenerateImageClick\(/)
    expect(wizard).not.toMatch(/onClick=\{\(\) => void onGenerateVideoClick\(/)
    expect(wizard).toMatch(/askCost\("video"\)/)
    expect(wizard).toMatch(/<AiCostDialog/)
  })

  it('sends the quality, brief and references the user confirmed to the server', () => {
    expect(wizard).toMatch(/generate-image",\s*\{[\s\S]*?quality[,\s][\s\S]*?brief[\s\S]*?references/)
  })

  // Product decision (2026-12-01): warn that it costs, let the user pick
  // the quality, but show no prices.
  it('lets the user pick the quality without showing prices', () => {
    expect(dialog).toMatch(/AD_IMAGE_QUALITIES\.map/)
    expect(dialog).not.toMatch(/adImageEstimateUsd|currency|t\("approx"|t\("billing"/)
  })
})

describe('AI designer (brief before generating)', () => {
  it('"Generar imagen con IA" opens the designer instead of generating', () => {
    expect(wizard).toMatch(/<AdDesignerDialog/)
    expect(wizard).toMatch(/onClick=\{openDesigner\}/)
  })

  it('chats with the designer endpoint and only lets generate once the brief is ready', () => {
    expect(designer).toMatch(/\/api\/publicidad\/designer/)
    expect(designer).toMatch(/disabled=\{[^}]*!briefReady\(brief\)/)
  })

  it('takes up to 3 reference images, each tagged with what it is', () => {
    expect(designer).toMatch(/MAX_REFERENCES/)
    expect(designer).toMatch(/REFERENCE_ROLES\.map/)
  })

  // User decision 2026-12-02: images looked pixelated/blurry in "Estándar";
  // "Alta" is pre-selected everywhere (the user can still pick Estándar).
  it('confirms the cost with high quality pre-selected', () => {
    expect(dialog).toMatch(/defaultQuality = "high"/)
    expect(designer).toMatch(/<AiCostDialog/)
    expect(designer).not.toMatch(/defaultQuality=/)
  })
})
