import { describe, expect, it } from 'vitest'
import { quickReplyInsertion } from './insert'

const IMG = 'https://abc.supabase.co/storage/v1/object/public/chat-media/account-1/torta.jpg'

describe('quickReplyInsertion', () => {
  it('a text-only reply goes to the text box', () => {
    expect(quickReplyInsertion({ content_text: 'Hola', media_url: null }, 1024)).toEqual({ text: 'Hola', image: null })
  })

  it('an image with a short text becomes an image with that caption', () => {
    expect(quickReplyInsertion({ content_text: 'Precios', media_url: IMG }, 1024)).toEqual({
      text: '',
      image: { mediaUrl: IMG, caption: 'Precios' },
    })
  })

  it('an image with a text too long for a caption: image alone + text in the box', () => {
    const long = 'x'.repeat(1025)
    expect(quickReplyInsertion({ content_text: long, media_url: IMG }, 1024)).toEqual({
      text: long,
      image: { mediaUrl: IMG, caption: '' },
    })
  })

  it('an image with no text', () => {
    expect(quickReplyInsertion({ content_text: null, media_url: IMG }, 1024)).toEqual({
      text: '',
      image: { mediaUrl: IMG, caption: '' },
    })
  })
})
