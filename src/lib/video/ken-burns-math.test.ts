import { describe, expect, it } from 'vitest'
import { computeCropRect, kenBurnsScale } from './ken-burns-math'

describe('kenBurnsScale', () => {
  it('starts at minScale and ends at maxScale when zooming in', () => {
    expect(kenBurnsScale(0, 'in')).toBeCloseTo(1.0)
    expect(kenBurnsScale(1, 'in')).toBeCloseTo(1.15)
  })

  it('starts at maxScale and ends at minScale when zooming out', () => {
    expect(kenBurnsScale(0, 'out')).toBeCloseTo(1.15)
    expect(kenBurnsScale(1, 'out')).toBeCloseTo(1.0)
  })

  it('clamps progress outside [0,1]', () => {
    expect(kenBurnsScale(-1, 'in')).toBeCloseTo(1.0)
    expect(kenBurnsScale(2, 'in')).toBeCloseTo(1.15)
  })
})

describe('computeCropRect', () => {
  it('covers the whole square image at progress 0 (no zoom yet), centered focal point', () => {
    const rect = computeCropRect(1000, 1000, 0, 'center', 'in')
    expect(rect.sSize).toBeCloseTo(1000)
    expect(rect.sx).toBeCloseTo(0)
    expect(rect.sy).toBeCloseTo(0)
  })

  it('shrinks the crop window as it zooms in toward the end of the clip', () => {
    const rect = computeCropRect(1000, 1000, 1, 'center', 'in')
    expect(rect.sSize).toBeCloseTo(1000 / 1.15, 2)
    // Centered focal point keeps the window centered on the image.
    expect(rect.sx).toBeCloseTo((1000 - rect.sSize) / 2, 2)
    expect(rect.sy).toBeCloseTo((1000 - rect.sSize) / 2, 2)
  })

  it('bases the crop window on the shorter side for a non-square image', () => {
    const rect = computeCropRect(1200, 800, 0, 'center', 'in')
    expect(rect.sSize).toBeCloseTo(800)
  })

  it('clamps the crop window so it never reads outside the image bounds near an edge focal point', () => {
    const rect = computeCropRect(1000, 1000, 1, 'right', 'in')
    const maxSx = 1000 - rect.sSize
    expect(rect.sx).toBeLessThanOrEqual(maxSx + 1e-6)
    expect(rect.sx).toBeGreaterThanOrEqual(0)
  })

  it('biases the crop window toward the focal point when there is room to', () => {
    const centered = computeCropRect(1000, 1000, 0.5, 'center', 'in')
    const right = computeCropRect(1000, 1000, 0.5, 'right', 'in')
    expect(right.sx).toBeGreaterThan(centered.sx)
  })
})
