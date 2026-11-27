import type { FeatureLike } from './palette'

export interface NormalizedAnnotation<T extends FeatureLike = FeatureLike> {
  id: string
  feature: T
  name: string
  start: number
  end: number
  span: number
  direction: 1 | -1 | 0
  startAngle: number
  endAngle: number
  midAngle: number
  arcSpan: number
  lane: number
}

export interface TickMark {
  bp: number
  label: string
  angle: number
  isOrigin: boolean
  isMajor?: boolean
}

export interface CalloutLayout<T extends FeatureLike = FeatureLike> {
  item: NormalizedAnnotation<T>
  anchorX: number
  anchorY: number
  elbowX: number
  elbowY: number
  labelX: number
  labelY: number
  side: 1 | -1
  textWidth: number
}

export interface ViewBoxBounds {
  minX: number
  minY: number
  width: number
  height: number
}

export interface VisibleBaseEntry {
  bpIndex: number
  base: string
  complement: string
  angle: number
}

export interface ClippedAngleRange {
  clippedStart: number
  clippedEnd: number
  clippedStartEdge: boolean
  clippedEndEdge: boolean
}

const NICE_STEPS = [
  1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000,
  100000,
]

const OVERVIEW_STEPS = [
  20, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000,
]

const COMPLEMENT_MAP: Record<string, string> = {
  A: 'T',
  T: 'A',
  U: 'A',
  C: 'G',
  G: 'C',
  R: 'Y',
  Y: 'R',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  S: 'S',
  W: 'W',
  N: 'N',
}

export function getComplementBase(base: string): string {
  const upper = base.toUpperCase()
  const comp = COMPLEMENT_MAP[upper] ?? upper
  return base === upper ? comp : comp.toLowerCase()
}

export function getDnaBaseColor(base: string): string {
  switch (base.toUpperCase()) {
    case 'A':
      return '#4ADE80'
    case 'T':
    case 'U':
      return '#F87171'
    case 'G':
      return '#FBBF24'
    case 'C':
      return '#60A5FA'
    default:
      return '#CBD5E1'
  }
}

export function normalizeAngle(rad: number): number {
  const twoPi = Math.PI * 2
  const r = rad % twoPi
  return r < 0 ? r + twoPi : r
}

export function signedAngle(rad: number): number {
  const norm = normalizeAngle(rad)
  return norm > Math.PI ? norm - Math.PI * 2 : norm
}

export function bpToAngle(bp: number, seqLen: number, rotationRad = 0): number {
  if (seqLen <= 0) return rotationRad
  return (bp / seqLen) * Math.PI * 2 + rotationRad
}

export function angleToBp(angleRad: number, seqLen: number, rotationRad = 0): number {
  if (seqLen <= 0) return 0
  const norm = normalizeAngle(angleRad - rotationRad)
  const bp = Math.round((norm / (Math.PI * 2)) * seqLen) % seqLen
  return bp < 0 ? bp + seqLen : bp
}

export function polarToXY(r: number, angleRad: number): { x: number; y: number } {
  return {
    x: r * Math.sin(angleRad),
    y: -r * Math.cos(angleRad),
  }
}

export function getRangeSpan(
  start: number,
  end: number,
  seqLen: number,
  circular: boolean,
): number {
  if (seqLen <= 0 || start < 0 || end < 0) return 0
  if (start <= end) {
    return Math.min(seqLen, end - start + 1)
  }
  if (circular) {
    return Math.min(seqLen, seqLen - start + end + 1)
  }
  return 0
}

export function resolveDirection(feature: FeatureLike): 1 | -1 | 0 {
  if (feature.arrowheadType === 'NONE') return 0
  if (feature.forward === true || feature.strand === 1) return 1
  if (feature.forward === false || feature.strand === -1) return -1
  return 0
}

export function estimateTextWidth(text: string, fontSize: number): number {
  let units = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code > 0x2e80) {
      units += 1.04
    } else if (code >= 65 && code <= 90) {
      units += 0.68
    } else if (
      text[i] === 'i' ||
      text[i] === 'l' ||
      text[i] === 'I' ||
      text[i] === '.' ||
      text[i] === ','
    ) {
      units += 0.34
    } else if (text[i] === ' ') {
      units += 0.3
    } else {
      units += 0.56
    }
  }
  return units * fontSize
}

export function formatBpNumber(bp: number): string {
  return bp.toLocaleString('en-US')
}

export function computeTicks(seqLen: number, circular: boolean, rotationRad = 0): TickMark[] {
  if (seqLen <= 0) return []
  const targetCount = circular ? 16 : 10
  const rawStep = seqLen / targetCount
  const step = OVERVIEW_STEPS.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 50000) * 50000

  const ticks: TickMark[] = []
  if (circular) {
    ticks.push({
      bp: seqLen,
      label: formatBpNumber(seqLen),
      angle: bpToAngle(0, seqLen, rotationRad),
      isOrigin: true,
      isMajor: true,
    })
    for (let bp = step; bp < seqLen; bp += step) {
      if (bp < step * 0.35 || seqLen - bp < step * 0.42) continue
      ticks.push({
        bp,
        label: formatBpNumber(bp),
        angle: bpToAngle(bp, seqLen, rotationRad),
        isOrigin: false,
        isMajor: true,
      })
    }
  } else {
    ticks.push({
      bp: 1,
      label: '1',
      angle: 0,
      isOrigin: true,
      isMajor: true,
    })
    for (let bp = step; bp < seqLen; bp += step) {
      if (bp < step * 0.35 || seqLen - bp < step * 0.35) continue
      ticks.push({
        bp,
        label: formatBpNumber(bp),
        angle: bp / seqLen,
        isOrigin: false,
        isMajor: true,
      })
    }
    ticks.push({
      bp: seqLen,
      label: formatBpNumber(seqLen),
      angle: 1,
      isOrigin: true,
      isMajor: true,
    })
  }
  return ticks
}

export function computeVisibleCircularRange(
  seqLen: number,
  rotationRad: number,
  visibleHalfAngle: number,
): { centerBp: number; visibleHalfBp: number; visibleBpCount: number } {
  if (seqLen <= 0) {
    return { centerBp: 0, visibleHalfBp: 0, visibleBpCount: 0 }
  }
  const centerBp = angleToBp(0, seqLen, rotationRad)
  const visibleHalfBp = Math.min(
    Math.ceil(seqLen / 2),
    Math.ceil((visibleHalfAngle / (Math.PI * 2)) * seqLen) + 2,
  )
  return {
    centerBp,
    visibleHalfBp,
    visibleBpCount: Math.min(seqLen, visibleHalfBp * 2 + 1),
  }
}

export function getVisibleCircularBases(
  sequence: string,
  seqLen: number,
  rotationRad: number,
  visibleHalfAngle: number,
): VisibleBaseEntry[] {
  if (seqLen <= 0 || !sequence) return []
  const { centerBp, visibleHalfBp } = computeVisibleCircularRange(
    seqLen,
    rotationRad,
    visibleHalfAngle,
  )
  const out: VisibleBaseEntry[] = []

  if (visibleHalfBp * 2 + 1 >= seqLen) {
    for (let bpIndex = 0; bpIndex < seqLen; bpIndex++) {
      const angle = signedAngle(bpToAngle(bpIndex + 0.5, seqLen, rotationRad))
      if (Math.abs(angle) <= visibleHalfAngle) {
        const base = sequence[bpIndex] || ''
        out.push({ bpIndex, base, complement: getComplementBase(base), angle })
      }
    }
  } else {
    for (let offset = -visibleHalfBp; offset <= visibleHalfBp; offset++) {
      const bpIndex = (((centerBp + offset) % seqLen) + seqLen) % seqLen
      const angle = signedAngle(bpToAngle(bpIndex + 0.5, seqLen, rotationRad))
      if (Math.abs(angle) <= visibleHalfAngle) {
        const base = sequence[bpIndex] || ''
        out.push({ bpIndex, base, complement: getComplementBase(base), angle })
      }
    }
  }

  out.sort((a, b) => a.angle - b.angle)
  return out
}

function getMinorStep(majorStep: number, visibleSpan: number): number {
  if (majorStep >= 100) return majorStep / 5
  if (majorStep === 50) return 10
  if (majorStep === 25 || majorStep === 20) return 5
  if (majorStep === 10) return visibleSpan <= 90 ? 1 : 2
  if (majorStep === 5) return 1
  return 0
}

export function computeZoomedCircularTicks(
  seqLen: number,
  rotationRad: number,
  visibleHalfAngle: number,
): TickMark[] {
  if (seqLen <= 0) return []
  const visibleSpan = Math.max(1, ((visibleHalfAngle * 2) / (Math.PI * 2)) * seqLen)
  const rawStep = visibleSpan / 10
  const majorStep = NICE_STEPS.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 50000) * 50000
  const minorStep = getMinorStep(majorStep, visibleSpan)

  const { centerBp, visibleHalfBp } = computeVisibleCircularRange(
    seqLen,
    rotationRad,
    visibleHalfAngle,
  )

  const ticks: TickMark[] = []
  const seen = new Set<number>()

  const considerBase = (bpIndex: number) => {
    if (seen.has(bpIndex)) return
    seen.add(bpIndex)
    const displayPos = bpIndex + 1
    const isOrigin = bpIndex === 0 || displayPos === seqLen
    const isMajor =
      isOrigin ||
      displayPos % majorStep === 0 ||
      (majorStep === 1 && displayPos >= 1)
    const isMinor = !isMajor && minorStep > 0 && displayPos % minorStep === 0
    if (!isMajor && !isMinor) return

    // Avoid crowding tick adjacent to origin 1 or seqLen
    if (
      !isOrigin &&
      majorStep > 5 &&
      (displayPos < majorStep * 0.35 || seqLen - displayPos < majorStep * 0.35)
    ) {
      return
    }

    const angle = signedAngle(bpToAngle(bpIndex + 0.5, seqLen, rotationRad))
    if (Math.abs(angle) > visibleHalfAngle) return

    ticks.push({
      bp: displayPos,
      label: formatBpNumber(displayPos),
      angle,
      isOrigin,
      isMajor,
    })
  }

  if (visibleHalfBp * 2 + 1 >= seqLen) {
    for (let bpIndex = 0; bpIndex < seqLen; bpIndex++) considerBase(bpIndex)
  } else {
    for (let offset = -visibleHalfBp; offset <= visibleHalfBp; offset++) {
      const bpIndex = (((centerBp + offset) % seqLen) + seqLen) % seqLen
      considerBase(bpIndex)
    }
  }

  ticks.sort((a, b) => a.angle - b.angle)
  return ticks
}

export function computeLinearZoomTicks(
  seqLen: number,
  startBp: number,
  endBp: number,
): Array<{ bp: number; label: string; isOrigin: boolean; isMajor: boolean }> {
  if (seqLen <= 0) return []
  const visibleSpan = Math.max(1, endBp - startBp)
  const rawStep = visibleSpan / 10
  const majorStep = NICE_STEPS.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 50000) * 50000
  const minorStep = getMinorStep(majorStep, visibleSpan)

  const minPos = Math.max(1, Math.floor(startBp) + 1)
  const maxPos = Math.min(seqLen, Math.ceil(endBp))
  const ticks: Array<{ bp: number; label: string; isOrigin: boolean; isMajor: boolean }> = []

  const tickStep = minorStep > 0 ? minorStep : majorStep
  const firstPos = Math.max(1, Math.floor(minPos / tickStep) * tickStep)
  if (minPos <= 1) {
    ticks.push({ bp: 1, label: '1', isOrigin: true, isMajor: true })
  }
  for (let pos = firstPos; pos <= maxPos; pos += tickStep) {
    if (pos <= 1 || pos >= seqLen) continue
    const isMajor = pos % majorStep === 0
    if (isMajor && (pos - 1 < majorStep * 0.25 || seqLen - pos < majorStep * 0.25)) continue
    ticks.push({
      bp: pos,
      label: formatBpNumber(pos),
      isOrigin: false,
      isMajor,
    })
  }
  if (maxPos >= seqLen && seqLen > 1) {
    ticks.push({ bp: seqLen, label: formatBpNumber(seqLen), isOrigin: true, isMajor: true })
  }
  return ticks
}

export function clipAngleRangeToWindow(
  startAngle: number,
  endAngle: number,
  halfWindow: number,
): ClippedAngleRange[] {
  if (halfWindow >= Math.PI - 0.015) {
    return [
      {
        clippedStart: startAngle,
        clippedEnd: endAngle,
        clippedStartEdge: false,
        clippedEndEdge: false,
      },
    ]
  }

  const twoPi = Math.PI * 2
  const span = endAngle - startAngle
  if (span >= twoPi - 0.01) {
    return [
      {
        clippedStart: -halfWindow,
        clippedEnd: halfWindow,
        clippedStartEdge: true,
        clippedEndEdge: true,
      },
    ]
  }

  const results: ClippedAngleRange[] = []
  for (let k = -2; k <= 2; k++) {
    const s = startAngle + k * twoPi
    const e = endAngle + k * twoPi
    if (e > -halfWindow && s < halfWindow) {
      results.push({
        clippedStart: Math.max(s, -halfWindow),
        clippedEnd: Math.min(e, halfWindow),
        clippedStartEdge: s < -halfWindow,
        clippedEndEdge: e > halfWindow,
      })
    }
  }
  return results
}

function anglesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
  padRad: number,
): boolean {
  const twoPi = Math.PI * 2
  const toSegments = (s: number, e: number): Array<[number, number]> => {
    const span = e - s
    if (span >= twoPi - 0.001) return [[0, twoPi]]
    const ns = normalizeAngle(s)
    const ne = ns + span
    if (ne <= twoPi) return [[ns, ne]]
    return [
      [ns, twoPi],
      [0, ne - twoPi],
    ]
  }
  const segA = toSegments(aStart - padRad * 0.5, aEnd + padRad * 0.5)
  const segB = toSegments(bStart - padRad * 0.5, bEnd + padRad * 0.5)
  for (const [s1, e1] of segA) {
    for (const [s2, e2] of segB) {
      if (s1 < e2 && s2 < e1) return true
    }
  }
  return false
}

export function packCircularLanes<T extends FeatureLike>(
  features: T[],
  seqLen: number,
  rotationRad = 0,
): NormalizedAnnotation<T>[] {
  if (seqLen <= 0) return []
  const items = features
    .filter((f) => {
      const span = getRangeSpan(f.start, f.end, seqLen, true)
      if (span <= 0) return false
      if ((f.type || '').toLowerCase() === 'source' && span / seqLen >= 0.95) return false
      return true
    })
    .map((feature, index) => {
      const span = getRangeSpan(feature.start, feature.end, seqLen, true)
      const rawArcSpan = Math.min((span / seqLen) * Math.PI * 2, Math.PI * 2 - 0.004)
      const displayArcSpan = Math.max(rawArcSpan, 0.016)
      const rawStartAngle = bpToAngle(feature.start, seqLen, rotationRad)
      const rawMid = rawStartAngle + rawArcSpan * 0.5
      const startAngle = rawMid - displayArcSpan * 0.5
      const endAngle = rawMid + displayArcSpan * 0.5
      return {
        id: String(feature.id ?? `${feature.name ?? 'feat'}-${feature.start}-${feature.end}-${index}`),
        feature,
        name: feature.name || feature.type || 'Unnamed',
        start: feature.start,
        end: feature.end,
        span,
        direction: resolveDirection(feature),
        startAngle,
        endAngle,
        midAngle: rawMid,
        arcSpan: displayArcSpan,
        lane: 0,
      }
    })
    .sort((a, b) => b.span - a.span || a.start - b.start)

  const lanes: Array<Array<{ startAngle: number; endAngle: number }>> = []
  const padRad = 0.02
  for (const item of items) {
    let placedLane = -1
    for (let l = 0; l < lanes.length; l++) {
      const collides = lanes[l].some((other) =>
        anglesOverlap(item.startAngle, item.endAngle, other.startAngle, other.endAngle, padRad),
      )
      if (!collides) {
        placedLane = l
        break
      }
    }
    if (placedLane === -1) {
      placedLane = lanes.length
      lanes.push([])
    }
    item.lane = placedLane
    lanes[placedLane].push({ startAngle: item.startAngle, endAngle: item.endAngle })
  }

  return items
}

export function buildCircularArcPath(
  rInner: number,
  rOuter: number,
  startAngle: number,
  endAngle: number,
): string {
  const span = Math.min(Math.max(endAngle - startAngle, 0.0005), Math.PI * 2 - 0.002)
  const clampedEnd = startAngle + span
  const largeArc = span > Math.PI ? 1 : 0
  const oStart = polarToXY(rOuter, startAngle)
  const oEnd = polarToXY(rOuter, clampedEnd)
  const iEnd = polarToXY(rInner, clampedEnd)
  const iStart = polarToXY(rInner, startAngle)
  return [
    `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
    `A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 ${largeArc} 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 ${largeArc} 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

export function buildCircularStrokeArcPath(
  r: number,
  startAngle: number,
  endAngle: number,
): string {
  const span = Math.min(Math.max(endAngle - startAngle, 0.001), Math.PI * 2 - 0.002)
  const clampedEnd = startAngle + span
  const largeArc = span > Math.PI ? 1 : 0
  const p1 = polarToXY(r, startAngle)
  const p2 = polarToXY(r, clampedEnd)
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
}

export function buildCircularArrowPath(opts: {
  rInner: number
  rOuter: number
  startAngle: number
  endAngle: number
  direction: 1 | -1 | 0
  clipStart?: boolean
  clipEnd?: boolean
}): string {
  const { rInner, rOuter, startAngle, endAngle, direction, clipStart, clipEnd } = opts
  const span = Math.min(Math.max(endAngle - startAngle, 0.0005), Math.PI * 2 - 0.003)
  const clampedEnd = startAngle + span
  const rMid = (rInner + rOuter) * 0.5
  const thickness = rOuter - rInner

  if (direction === 0 || (direction === 1 && clipEnd) || (direction === -1 && clipStart)) {
    return buildCircularArcPath(rInner, rOuter, startAngle, clampedEnd)
  }

  const maxTipPx = Math.min(12.5, thickness * 0.85)
  const tipAngle = Math.min(span * 0.48, maxTipPx / Math.max(rMid, 1))

  if (direction === 1) {
    const bodyEnd = clampedEnd - tipAngle
    const bodySpan = bodyEnd - startAngle
    const largeArc = bodySpan > Math.PI ? 1 : 0
    const oStart = polarToXY(rOuter, startAngle)
    const oBodyEnd = polarToXY(rOuter, bodyEnd)
    const tip = polarToXY(rMid, clampedEnd)
    const iBodyEnd = polarToXY(rInner, bodyEnd)
    const iStart = polarToXY(rInner, startAngle)
    return [
      `M ${oStart.x.toFixed(2)} ${oStart.y.toFixed(2)}`,
      `A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 ${largeArc} 1 ${oBodyEnd.x.toFixed(2)} ${oBodyEnd.y.toFixed(2)}`,
      `L ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
      `L ${iBodyEnd.x.toFixed(2)} ${iBodyEnd.y.toFixed(2)}`,
      `A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 ${largeArc} 0 ${iStart.x.toFixed(2)} ${iStart.y.toFixed(2)}`,
      'Z',
    ].join(' ')
  }

  const bodyStart = startAngle + tipAngle
  const bodySpan = clampedEnd - bodyStart
  const largeArc = bodySpan > Math.PI ? 1 : 0
  const tip = polarToXY(rMid, startAngle)
  const oBodyStart = polarToXY(rOuter, bodyStart)
  const oEnd = polarToXY(rOuter, clampedEnd)
  const iEnd = polarToXY(rInner, clampedEnd)
  const iBodyStart = polarToXY(rInner, bodyStart)
  return [
    `M ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
    `L ${oBodyStart.x.toFixed(2)} ${oBodyStart.y.toFixed(2)}`,
    `A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 ${largeArc} 1 ${oEnd.x.toFixed(2)} ${oEnd.y.toFixed(2)}`,
    `L ${iEnd.x.toFixed(2)} ${iEnd.y.toFixed(2)}`,
    `A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 ${largeArc} 0 ${iBodyStart.x.toFixed(2)} ${iBodyStart.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

export function buildInternalTextArcPath(opts: {
  rMid: number
  bandHeight: number
  startAngle: number
  endAngle: number
  direction: 1 | -1 | 0
  label: string
  fontSize: number
  clipStart?: boolean
  clipEnd?: boolean
}): { d: string; flipped: boolean } | null {
  const { rMid, bandHeight, startAngle, endAngle, direction, label, fontSize, clipStart, clipEnd } =
    opts
  const span = Math.min(endAngle - startAngle, Math.PI * 2 - 0.004)
  if (span <= 0.0005) return null
  const hasStartTip = direction === -1 && !clipStart
  const hasEndTip = direction === 1 && !clipEnd
  const maxTipPx = Math.min(12.5, bandHeight * 0.85)
  const tipAngle = Math.min(span * 0.48, maxTipPx / Math.max(rMid, 1))

  const bodyStart = hasStartTip ? startAngle + tipAngle : startAngle
  const bodyEnd = hasEndTip ? startAngle + span - tipAngle : startAngle + span
  const bodySpan = bodyEnd - bodyStart
  if (bodySpan <= 0.001) return null

  const availablePx = bodySpan * rMid - 12
  const textWidth = estimateTextWidth(label, fontSize)
  if (availablePx < textWidth) return null

  const bodyMid = (bodyStart + bodyEnd) * 0.5
  const normMid = normalizeAngle(bodyMid)
  const flipped = normMid > Math.PI * 0.52 && normMid < Math.PI * 1.48
  const largeArc = bodySpan > Math.PI ? 1 : 0

  if (!flipped) {
    const p1 = polarToXY(rMid, bodyStart)
    const p2 = polarToXY(rMid, bodyEnd)
    return {
      d: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${rMid.toFixed(2)} ${rMid.toFixed(2)} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
      flipped: false,
    }
  }

  const p1 = polarToXY(rMid, bodyEnd)
  const p2 = polarToXY(rMid, bodyStart)
  return {
    d: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${rMid.toFixed(2)} ${rMid.toFixed(2)} 0 ${largeArc} 0 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    flipped: true,
  }
}

function relaxSideLabels(
  entries: Array<{ initialY: number; minGap: number }>,
  minYBound: number,
  maxYBound: number,
): number[] {
  if (!entries.length) return []
  const ys = entries.map((e) => e.initialY)
  for (let i = 1; i < ys.length; i++) {
    const gap = Math.max(entries[i - 1].minGap, entries[i].minGap)
    if (ys[i] < ys[i - 1] + gap) {
      ys[i] = ys[i - 1] + gap
    }
  }
  if (ys[ys.length - 1] > maxYBound) {
    ys[ys.length - 1] = maxYBound
    for (let i = ys.length - 2; i >= 0; i--) {
      const gap = Math.max(entries[i].minGap, entries[i + 1].minGap)
      if (ys[i] > ys[i + 1] - gap) {
        ys[i] = ys[i + 1] - gap
      }
    }
  }
  if (ys[0] < minYBound) {
    const shift = minYBound - ys[0]
    for (let i = 0; i < ys.length; i++) {
      ys[i] += shift
    }
    for (let i = 1; i < ys.length; i++) {
      const gap = Math.max(entries[i - 1].minGap, entries[i].minGap)
      if (ys[i] < ys[i - 1] + gap) {
        ys[i] = ys[i - 1] + gap
      }
    }
  }
  return ys
}

export function layoutCircularCallouts<T extends FeatureLike>(opts: {
  items: NormalizedAnnotation<T>[]
  rLane0Outer: number
  laneHeight: number
  laneGap: number
  rBackbone: number
  rElbow: number
  fontSize: number
}): { callouts: CalloutLayout<T>[]; viewBox: ViewBoxBounds } {
  const { items, rLane0Outer, laneHeight, laneGap, rBackbone, rElbow, fontSize } = opts

  const raw = items.map((item) => {
    const rOuter = rLane0Outer - item.lane * (laneHeight + laneGap)
    const rAnchor = Math.max(rOuter - laneHeight * 0.25, 24)
    const anchor = polarToXY(rAnchor, item.midAngle)
    const elbow = polarToXY(rElbow, item.midAngle)
    const sinVal = Math.sin(item.midAngle)
    const side: 1 | -1 = sinVal >= -0.02 ? 1 : -1
    const textWidth = estimateTextWidth(item.name, fontSize)
    return { item, anchor, elbow, side, textWidth }
  })

  const right = raw.filter((d) => d.side === 1).sort((a, b) => a.elbow.y - b.elbow.y)
  const left = raw.filter((d) => d.side === -1).sort((a, b) => a.elbow.y - b.elbow.y)

  const minGap = 17
  const yLimit = rElbow + 52
  const rightYs = relaxSideLabels(
    right.map((d) => ({ initialY: d.elbow.y, minGap })),
    -yLimit,
    yLimit,
  )
  const leftYs = relaxSideLabels(
    left.map((d) => ({ initialY: d.elbow.y, minGap })),
    -yLimit,
    yLimit,
  )

  const buildSide = (group: typeof raw, ys: number[]): CalloutLayout<T>[] =>
    group.map((entry, idx) => {
      const labelY = ys[idx]
      const yClamped = Math.min(Math.abs(labelY), rElbow * 0.88)
      const haloX = Math.sqrt(Math.max(0, (rElbow + 14) ** 2 - yClamped ** 2))
      const labelX = entry.side * Math.max(Math.abs(entry.elbow.x) + 16, haloX)
      return {
        item: entry.item,
        anchorX: entry.anchor.x,
        anchorY: entry.anchor.y,
        elbowX: entry.elbow.x,
        elbowY: entry.elbow.y,
        labelX,
        labelY,
        side: entry.side,
        textWidth: entry.textWidth,
      }
    })

  const callouts = [...buildSide(right, rightYs), ...buildSide(left, leftYs)]

  const outerRingPad = rBackbone + 48
  let minX = -outerRingPad
  let maxX = outerRingPad
  let minY = -outerRingPad
  let maxY = outerRingPad

  for (const c of callouts) {
    if (c.side === 1) {
      minX = Math.min(minX, c.labelX)
      maxX = Math.max(maxX, c.labelX + c.textWidth + 14)
    } else {
      minX = Math.min(minX, c.labelX - c.textWidth - 14)
      maxX = Math.max(maxX, c.labelX)
    }
    minY = Math.min(minY, c.labelY - 14)
    maxY = Math.max(maxY, c.labelY + 14)
  }

  const margin = 16
  return {
    callouts,
    viewBox: {
      minX: Math.floor(minX - margin),
      minY: Math.floor(minY - margin),
      width: Math.ceil(maxX - minX + margin * 2),
      height: Math.ceil(maxY - minY + margin * 2),
    },
  }
}

export interface LinearAnnotationItem<T extends FeatureLike = FeatureLike> {
  id: string
  feature: T
  name: string
  start: number
  end: number
  span: number
  direction: 1 | -1 | 0
  lane: number
}

export function packLinearLanes<T extends FeatureLike>(
  features: T[],
  seqLen: number,
): LinearAnnotationItem<T>[] {
  if (seqLen <= 0) return []
  const items = features
    .filter((f) => {
      const span = getRangeSpan(f.start, f.end, seqLen, false)
      if (span <= 0) return false
      if ((f.type || '').toLowerCase() === 'source' && span / seqLen >= 0.95) return false
      return true
    })
    .map((feature, idx) => ({
      id: String(feature.id ?? `${feature.name ?? 'feat'}-${feature.start}-${feature.end}-${idx}`),
      feature,
      name: feature.name || feature.type || 'Unnamed',
      start: Math.max(0, feature.start),
      end: Math.min(seqLen - 1, feature.end),
      span: getRangeSpan(feature.start, feature.end, seqLen, false),
      direction: resolveDirection(feature),
      lane: 0,
    }))
    .sort((a, b) => b.span - a.span || a.start - b.start)

  const lanes: Array<Array<{ start: number; end: number }>> = []
  const padBp = Math.max(1, seqLen * 0.008)
  for (const item of items) {
    let placed = -1
    for (let l = 0; l < lanes.length; l++) {
      const collides = lanes[l].some(
        (other) => item.start - padBp <= other.end && other.start <= item.end + padBp,
      )
      if (!collides) {
        placed = l
        break
      }
    }
    if (placed === -1) {
      placed = lanes.length
      lanes.push([])
    }
    item.lane = placed
    lanes[placed].push({ start: item.start, end: item.end })
  }
  return items
}

export function buildLinearArrowPath(opts: {
  x1: number
  x2: number
  y: number
  height: number
  direction: 1 | -1 | 0
  clipStart?: boolean
  clipEnd?: boolean
}): string {
  const { x1, x2, y, height, direction, clipStart, clipEnd } = opts
  const w = Math.max(x2 - x1, 4)
  const right = x1 + w
  const midY = y + height * 0.5

  if (direction === 0 || (direction === 1 && clipEnd) || (direction === -1 && clipStart)) {
    const r = Math.min(3, w * 0.3, height * 0.25)
    return [
      `M ${x1 + r} ${y}`,
      `L ${right - r} ${y}`,
      `Q ${right} ${y} ${right} ${y + r}`,
      `L ${right} ${y + height - r}`,
      `Q ${right} ${y + height} ${right - r} ${y + height}`,
      `L ${x1 + r} ${y + height}`,
      `Q ${x1} ${y + height} ${x1} ${y + height - r}`,
      `L ${x1} ${y + r}`,
      `Q ${x1} ${y} ${x1 + r} ${y}`,
      'Z',
    ].join(' ')
  }

  const tipW = Math.min(w * 0.45, Math.min(11, height * 0.72))

  if (direction === 1) {
    const shoulder = right - tipW
    return [
      `M ${x1} ${y}`,
      `L ${shoulder} ${y}`,
      `L ${right} ${midY}`,
      `L ${shoulder} ${y + height}`,
      `L ${x1} ${y + height}`,
      'Z',
    ].join(' ')
  }

  const shoulder = x1 + tipW
  return [
    `M ${x1} ${midY}`,
    `L ${shoulder} ${y}`,
    `L ${right} ${y}`,
    `L ${right} ${y + height}`,
    `L ${shoulder} ${y + height}`,
    'Z',
  ].join(' ')
}

export type WheelGestureResult =
  | { kind: 'pan'; deltaPx: number }
  | { kind: 'zoom'; factor: number }
  | { kind: 'none' }

export function classifyWheelGesture(input: {
  deltaX: number
  deltaY: number
  deltaMode?: number
  ctrlKey?: boolean
  shiftKey?: boolean
  isZoomed: boolean
}): WheelGestureResult {
  const { deltaX, deltaY, deltaMode = 0, ctrlKey = false, shiftKey = false, isZoomed } = input
  const scale = deltaMode === 1 ? 16 : deltaMode === 2 ? 240 : 1
  const dx = deltaX * scale
  const dy = deltaY * scale

  // Trackpad pinch-to-zoom arrives as ctrlKey + deltaY in Chromium.
  if (ctrlKey) {
    if (Math.abs(dy) < 0.5) return { kind: 'none' }
    const clampedDy = Math.max(-120, Math.min(120, dy))
    return { kind: 'zoom', factor: Math.exp(-clampedDy * 0.01) }
  }

  // Horizontal wheel / two-finger swipe / Shift+wheel pans along the zoomed sequence.
  if (isZoomed) {
    const horizontalDominant = Math.abs(dx) > Math.abs(dy) && Math.abs(dx) >= 0.5
    const shiftPan = shiftKey && Math.abs(dy) >= 0.5
    if (horizontalDominant || shiftPan) {
      const panPx = Math.abs(dx) >= Math.abs(dy) ? dx : dy
      return { kind: 'pan', deltaPx: panPx }
    }
  } else if (Math.abs(dx) > Math.abs(dy)) {
    return { kind: 'none' }
  }

  if (Math.abs(dy) < 1) return { kind: 'none' }
  const clampedDy = Math.max(-140, Math.min(140, dy))
  return { kind: 'zoom', factor: Math.exp(-clampedDy * 0.0032) }
}

