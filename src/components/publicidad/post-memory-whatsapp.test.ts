import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const wizard = readFileSync(join(__dirname, 'create-post-wizard.tsx'), 'utf8')
const designer = readFileSync(join(__dirname, 'ad-designer-dialog.tsx'), 'utf8')
const library = readFileSync(join(__dirname, 'post-library.tsx'), 'utf8')
const page = readFileSync(join(__dirname, '..', '..', 'app', '(dashboard)', 'publicidad', 'page.tsx'), 'utf8')

// "Hoy creo mi publicidad y mañana entro a modificarla": the designer's
// chat, brief and attached images are saved with the post.
describe('AI designer memory per post', () => {
  it('loads the saved session when a post is opened for editing', () => {
    expect(page).toMatch(/select\(\s*"[^"]*design_session/)
    expect(library).toMatch(/design_session:\s*sanitizeDesignSession\(p\.design_session\)/)
  })

  it('restores the session in the designer and continues from it', () => {
    expect(designer).toMatch(/initialSession/)
    expect(designer).toMatch(/onSessionChange(Ref\.current)?\(\{\s*brief,\s*messages,\s*references/)
    // The automatic first proposal only runs for a brand-new chat.
    expect(designer).toMatch(/open && !startedRef\.current && messages\.length === 0/)
  })

  it('gives each wizard opening its own designer (no leftovers from another post)', () => {
    expect(wizard).toMatch(/<AdDesignerDialog[\s\S]*?key=\{designerKey\}/)
    expect(wizard).toMatch(/initialSession=\{draft\.design_session\}/)
  })

  it('saves the session with the post', () => {
    expect(wizard).toMatch(/design_session:\s*draft\.design_session/)
  })

  it('removes the reference images from storage when the post is deleted', () => {
    expect(library).toMatch(/sanitizeDesignSession\(p\.design_session\)\?\.references[\s\S]*?deleteAccountMedia/)
  })
})

describe('"Escríbenos por WhatsApp" link on the post', () => {
  it('offers the connected WhatsApp number and saves it with a reference code', () => {
    expect(wizard).toMatch(/from\("whatsapp_config"\)[\s\S]*?display_phone_number/)
    expect(wizard).toMatch(/whatsapp_number:\s*whatsappNumber/)
    expect(wizard).toMatch(/ref_code:\s*whatsappNumber \? draft\.ref_code \?\? generateRefCode\(\) : null/)
  })

  it('previews the caption exactly as it will be published on each platform', () => {
    expect(wizard).toMatch(/composePostCaption\(/)
    expect(page).toMatch(/whatsapp_number, ref_code/)
  })
})
