import { describe, expect, it } from 'vitest'
import {
  DEFAULT_STORYBOARD,
  parseVideoStoryboard,
  buildVideoStoryboardSystemPrompt,
} from './ad-video-storyboard'

describe('parseVideoStoryboard', () => {
  it('parses a well-formed storyboard', () => {
    const raw = JSON.stringify({
      focalPoint: 'right',
      zoom: 'out',
      overlays: [{ text: '20% OFF', startSec: 0, endSec: 2 }],
    })
    expect(parseVideoStoryboard(raw, 6)).toEqual({
      focalPoint: 'right',
      zoom: 'out',
      overlays: [{ text: '20% OFF', startSec: 0, endSec: 2 }],
    })
  })

  it('strips a ```json code fence before parsing', () => {
    const raw = '```json\n{"focalPoint":"left","zoom":"in","overlays":[]}\n```'
    expect(parseVideoStoryboard(raw, 6)).toEqual({
      focalPoint: 'left',
      zoom: 'in',
      overlays: [],
    })
  })

  it('falls back to the full default on completely malformed text', () => {
    expect(parseVideoStoryboard('not json at all', 6)).toEqual(DEFAULT_STORYBOARD)
  })

  it('falls back to "center" on an unknown focalPoint value', () => {
    const raw = JSON.stringify({ focalPoint: 'nowhere', zoom: 'in', overlays: [] })
    expect(parseVideoStoryboard(raw, 6).focalPoint).toBe('center')
  })

  it('falls back to "in" on an unknown zoom value', () => {
    const raw = JSON.stringify({ focalPoint: 'center', zoom: 'sideways', overlays: [] })
    expect(parseVideoStoryboard(raw, 6).zoom).toBe('in')
  })

  it('defaults overlays to [] when the field is missing', () => {
    const raw = JSON.stringify({ focalPoint: 'center', zoom: 'in' })
    expect(parseVideoStoryboard(raw, 6).overlays).toEqual([])
  })

  it('clamps an overlay whose timing falls outside the clip duration', () => {
    const raw = JSON.stringify({
      focalPoint: 'center',
      zoom: 'in',
      overlays: [{ text: 'CTA', startSec: -5, endSec: 99 }],
    })
    expect(parseVideoStoryboard(raw, 6).overlays).toEqual([{ text: 'CTA', startSec: 0, endSec: 6 }])
  })

  it('drops an overlay whose endSec is not after its startSec', () => {
    const raw = JSON.stringify({
      focalPoint: 'center',
      zoom: 'in',
      overlays: [
        { text: 'bad', startSec: 3, endSec: 3 },
        { text: 'good', startSec: 1, endSec: 2 },
      ],
    })
    expect(parseVideoStoryboard(raw, 6).overlays).toEqual([{ text: 'good', startSec: 1, endSec: 2 }])
  })

  it('drops an overlay with empty or whitespace-only text', () => {
    const raw = JSON.stringify({
      focalPoint: 'center',
      zoom: 'in',
      overlays: [{ text: '   ', startSec: 0, endSec: 2 }],
    })
    expect(parseVideoStoryboard(raw, 6).overlays).toEqual([])
  })

  it('keeps at most 3 overlays', () => {
    const raw = JSON.stringify({
      focalPoint: 'center',
      zoom: 'in',
      overlays: [
        { text: '1', startSec: 0, endSec: 1 },
        { text: '2', startSec: 1, endSec: 2 },
        { text: '3', startSec: 2, endSec: 3 },
        { text: '4', startSec: 3, endSec: 4 },
      ],
    })
    expect(parseVideoStoryboard(raw, 6).overlays).toHaveLength(3)
  })

  it('truncates overlay text longer than 60 characters', () => {
    const longText = 'x'.repeat(100)
    const raw = JSON.stringify({
      focalPoint: 'center',
      zoom: 'in',
      overlays: [{ text: longText, startSec: 0, endSec: 2 }],
    })
    const result = parseVideoStoryboard(raw, 6)
    expect(result.overlays[0]!.text.length).toBe(60)
  })
})

describe('buildVideoStoryboardSystemPrompt', () => {
  it('asks for strict JSON and documents the schema', () => {
    const prompt = buildVideoStoryboardSystemPrompt(null)
    expect(prompt).toMatch(/json/i)
    expect(prompt).toContain('focalPoint')
    expect(prompt).toContain('zoom')
    expect(prompt).toContain('overlays')
  })

  it('anchors to the real product name when given', () => {
    const prompt = buildVideoStoryboardSystemPrompt({ name: 'Combo familiar' })
    expect(prompt).toContain('Combo familiar')
  })
})
