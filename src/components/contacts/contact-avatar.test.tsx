import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ContactAvatar } from './contact-avatar'

describe('ContactAvatar', () => {
  it('draws the illustrated avatar when there is no photo', () => {
    const html = renderToStaticMarkup(<ContactAvatar contact={{ phone: '51980740893', name: '~renrv' }} />)
    expect(html).toContain('src="data:image/svg+xml')
    expect(html).toContain('rounded-full')
  })

  it('uses the real photo when the contact has one', () => {
    const html = renderToStaticMarkup(
      <ContactAvatar contact={{ avatarUrl: 'https://cdn.example.com/a.jpg', phone: '519', name: 'Ana' }} />,
    )
    expect(html).toContain('src="https://cdn.example.com/a.jpg"')
    expect(html).not.toContain('data:image/svg+xml')
  })

  it('accepts a size class', () => {
    const html = renderToStaticMarkup(<ContactAvatar contact={{ phone: '519' }} className="size-16" />)
    expect(html).toContain('size-16')
  })
})
