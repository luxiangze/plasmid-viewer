import { getMessages } from './i18n'

export interface FeatureVisualStyle {
  fill: string
  stroke: string
  internalText: string
  calloutText: string
}

export interface FeatureLike {
  id?: string | number
  name?: string
  type?: string
  start: number
  end: number
  strand?: number
  forward?: boolean
  arrowheadType?: string
  color?: string
  notes?: Record<string, unknown>
}

function parseColorToRgb(rawColor?: string): [number, number, number] | null {
  if (!rawColor) return null
  const c = rawColor.trim().toLowerCase()
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c)
  if (hexMatch) {
    const h = hexMatch[1]
    if (h.length === 3) {
      return [
        parseInt(h[0] + h[0], 16),
        parseInt(h[1] + h[1], 16),
        parseInt(h[2] + h[2], 16),
      ]
    }
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ]
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c)
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])]
  }
  if (typeof document !== 'undefined') {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#010203'
      ctx.fillStyle = rawColor
      const normalized = ctx.fillStyle
      if (normalized.startsWith('#') && normalized.length === 7) {
        return [
          parseInt(normalized.slice(1, 3), 16),
          parseInt(normalized.slice(3, 5), 16),
          parseInt(normalized.slice(5, 7), 16),
        ]
      }
    }
  }
  return null
}

function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b)
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`
}

function scaleRgb(r: number, g: number, b: number, factor: number): string {
  return rgbToHex(r * factor, g * factor, b * factor)
}

export function getFeatureVisualStyle(feature: FeatureLike): FeatureVisualStyle {
  const rgb = parseColorToRgb(feature.color)
  if (!rgb) {
    return {
      fill: '#DCE5F2',
      stroke: '#475569',
      internalText: '#1E293B',
      calloutText: '#334155',
    }
  }

  const [r, g, b] = rgb
  const lum = relativeLuminance(r, g, b)

  // Preserve white/near-white SnapGene features (e.g. promoters) with crisp slate borders.
  // Check min channel so bright saturated yellow (#ffff00) is NOT treated as white.
  if (Math.min(r, g, b) >= 240 && lum > 0.9) {
    return {
      fill: '#FFFFFF',
      stroke: '#64748B',
      internalText: '#1E293B',
      calloutText: '#475569',
    }
  }

  const stroke = lum > 0.5 ? scaleRgb(r, g, b, 0.56) : scaleRgb(r, g, b, 0.68)
  const internalText = lum > 0.36 ? '#111827' : '#FFFFFF'

  let calloutFactor = 1
  if (lum > 0.65) calloutFactor = 0.4
  else if (lum > 0.4) calloutFactor = 0.54
  else if (lum > 0.22) calloutFactor = 0.74
  const calloutText = calloutFactor === 1 ? rgbToHex(r, g, b) : scaleRgb(r, g, b, calloutFactor)

  return {
    fill: rgbToHex(r, g, b),
    stroke,
    internalText,
    calloutText,
  }
}

export function normalizeAnnotationList<T extends FeatureLike>(
  collection: T[] | Record<string, T> | undefined | null,
): T[] {
  if (!collection) return []
  return Array.isArray(collection) ? collection : Object.values(collection)
}

export function formatFeatureDirection(feature: FeatureLike): string {
  const m = getMessages()
  if (feature.arrowheadType === 'NONE') return m.directionNone
  if (feature.forward === true || feature.strand === 1) return m.directionForward
  if (feature.forward === false || feature.strand === -1) return m.directionReverse
  return m.directionNone
}
