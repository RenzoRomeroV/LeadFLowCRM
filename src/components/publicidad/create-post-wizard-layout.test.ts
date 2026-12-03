import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Editing a post with a long caption grew the auto-sizing textareas (and the
// dialog with them) to ~2200px: the dialog overflowed the screen, cut off at
// the top and bottom with no way to reach its buttons.
const src = readFileSync(join(__dirname, 'create-post-wizard.tsx'), 'utf8')

describe('create/edit post dialog layout', () => {
  it('caps the dialog to the viewport and scrolls inside it', () => {
    const m = src.match(/<DialogContent className="([^"]*)"/)
    expect(m).not.toBeNull()
    expect(m![1]).toMatch(/\bmax-h-\[90vh\]/)
    expect(m![1]).toMatch(/\boverflow-y-auto\b/)
  })

  it('caps the idea and caption textareas so a long text scrolls instead of stretching the dialog', () => {
    const areas = [...src.matchAll(/<Textarea[\s\S]*?className="([^"]*)"/g)].map((x) => x[1])
    expect(areas.length).toBeGreaterThanOrEqual(2)
    for (const cls of areas.slice(0, 2)) {
      expect(cls).toMatch(/\bmax-h-\S+/)
      expect(cls).toMatch(/\boverflow-y-auto\b/)
    }
  })
})
