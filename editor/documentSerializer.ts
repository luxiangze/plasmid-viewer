import { jsonToGenbank } from '@teselagen/bio-parsers'
import type { FeatureLike } from './palette'

export interface FeatureEditPatch {
  name: string
  type: string
  start: number
  end: number
  direction: 1 | -1 | 0
  color?: string
  note?: string
}

export type SequenceDataLike = {
  name?: string
  sequence: string
  size?: number
  circular?: boolean
  features?: FeatureLike[] | Record<string, FeatureLike>
  primers?: FeatureLike[] | Record<string, FeatureLike>
  [key: string]: unknown
}

export const COMMON_FEATURE_TYPES = [
  'CDS',
  'promoter',
  'terminator',
  'rep_origin',
  'primer_bind',
  'misc_feature',
  'gene',
  'protein_bind',
  'regulatory',
  'enhancer',
  'polyA_signal',
  'intron',
  'exon',
  'source',
] as const

export const FEATURE_COLOR_PRESETS = [
  '#F97316',
  '#38BDF8',
  '#22C55E',
  '#A855F7',
  '#EC4899',
  '#EAB308',
  '#14B8A6',
  '#6366F1',
  '#64748B',
  '#993366',
] as const

function normalizeHexColor(raw?: string): string | undefined {
  if (!raw) return undefined
  const c = raw.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c.toLowerCase()
  const short = /^#([0-9a-fA-F]{3})$/.exec(c)
  if (short) {
    const [r, g, b] = short[1].split('')
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return c
}

/** Return a shallow-updated feature object applying edits from the Feature Editor modal. */
export function applyFeaturePatch(feature: FeatureLike, patch: FeatureEditPatch): FeatureLike {
  const trimmedName = patch.name.trim()
  const trimmedType = patch.type.trim()
  const normalizedColor = normalizeHexColor(patch.color)
  const coordsChanged = patch.start !== feature.start || patch.end !== feature.end

  const nextNotes: Record<string, unknown> = { ...(feature.notes ?? {}) }
  delete nextNotes.label
  delete nextNotes.color
  delete nextNotes.labelColor
  if (patch.note !== undefined) {
    const trimmedNote = patch.note.trim()
    if (trimmedNote) {
      nextNotes.note = [trimmedNote]
    } else {
      delete nextNotes.note
    }
  }

  const next: FeatureLike & { locations?: unknown } = {
    ...feature,
    name: trimmedName,
    type: trimmedType,
    start: patch.start,
    end: patch.end,
    strand: patch.direction === -1 ? -1 : 1,
    forward: patch.direction !== -1,
    arrowheadType: patch.direction === 0 ? 'NONE' : patch.direction === -1 ? 'BOTTOM' : 'TOP',
    notes: nextNotes,
  }
  if (coordsChanged) {
    delete next.locations
  }
  if (normalizedColor) {
    next.color = normalizedColor
  }
  return next
}

function sanitizeFeatureForGenbank(feature: FeatureLike): FeatureLike {
  const sanitizedNotes: Record<string, string[]> = {}
  if (feature.notes && typeof feature.notes === 'object') {
    for (const [key, rawVal] of Object.entries(feature.notes)) {
      if (key === 'label' || key === 'color' || key === 'labelColor') continue
      if (Array.isArray(rawVal)) {
        const list = rawVal.map((v) => String(v ?? '').trim()).filter(Boolean)
        if (list.length) sanitizedNotes[key] = list
      } else if (rawVal != null) {
        const s = String(rawVal).trim()
        if (s) sanitizedNotes[key] = [s]
      }
    }
  }

  const clone: FeatureLike = {
    ...feature,
    notes: sanitizedNotes,
  }
  if (clone.color != null) {
    clone.color = String(clone.color)
  }
  return clone
}

/** Serialize one or more sequence records back into GenBank text, preserving line endings. */
export function serializeGenbankRecords(
  records: SequenceDataLike[],
  originalText: string,
): string {
  if (!records.length) {
    throw new Error('Cannot serialize empty GenBank record list')
  }
  const eol = /\r\n/.test(originalText) ? '\r\n' : '\n'
  const hasTrailingNewline = /(?:\r\n|\n|\r)$/.test(originalText)

  const serializedChunks = records.map((rec) => {
    const rawFeatures = Array.isArray(rec.features)
      ? rec.features
      : Object.values(rec.features ?? {})
    const sanitized = {
      ...rec,
      size: rec.sequence.length,
      features: rawFeatures.map(sanitizeFeatureForGenbank),
    }
    const text = jsonToGenbank(sanitized, { reformatSeqName: false })
    if (!text || typeof text !== 'string') {
      throw new Error('GenBank serialization failed')
    }
    return text.replaceAll('\r\n', '\n').trimEnd()
  })

  const joined = serializedChunks.join('\n').replaceAll('\n', eol)
  return hasTrailingNewline ? `${joined}${eol}` : joined
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function getXmlAttr(tagAttrs: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
  const m = re.exec(tagAttrs)
  return m ? (m[1] ?? m[2] ?? '') : undefined
}

function setOrRemoveXmlAttr(
  tagAttrs: string,
  attrName: string,
  attrValue: string | null,
): string {
  const re = new RegExp(`(\\s*\\b${attrName}\\s*=\\s*(?:"[^"]*"|'[^']*'))`)
  if (attrValue === null) {
    return tagAttrs.replace(re, '')
  }
  const replacement = ` ${attrName}="${escapeXmlAttr(attrValue)}"`
  if (re.test(tagAttrs)) {
    return tagAttrs.replace(re, replacement)
  }
  return `${tagAttrs}${replacement}`
}

function toSnapGeneRanges(
  start0: number,
  end0: number,
  seqLen: number,
  circular: boolean,
): Array<[number, number]> {
  if (circular && start0 > end0) {
    return [
      [start0 + 1, seqLen],
      [1, end0 + 1],
    ]
  }
  return [[start0 + 1, end0 + 1]]
}

function rebuildFeatureSegments(
  inner: string,
  ranges: Array<[number, number]>,
  colorOverride?: string,
): string {
  const segmentRe = /<Segment\b([^>]*?)(?:\/>|>[\s\S]*?<\/Segment>)/g
  const firstSegmentMatch = /<Segment\b([^>]*?)(?:\/>|>[\s\S]*?<\/Segment>)/.exec(inner)
  const existingSegAttrs = firstSegmentMatch?.[1] ?? ' type="standard"'
  let baseSegAttrs = existingSegAttrs
  if (colorOverride) {
    baseSegAttrs = setOrRemoveXmlAttr(baseSegAttrs, 'color', colorOverride)
  }
  if (!getXmlAttr(baseSegAttrs, 'type')) {
    baseSegAttrs = setOrRemoveXmlAttr(baseSegAttrs, 'type', 'standard')
  }

  const rebuiltSegments = ranges
    .map(([s1, e1]) => `<Segment${setOrRemoveXmlAttr(baseSegAttrs, 'range', `${s1}-${e1}`)}/>`)
    .join('')

  if (!firstSegmentMatch) {
    return `${rebuiltSegments}${inner}`
  }

  let replacedSegments = false
  return inner.replace(segmentRe, () => {
    if (!replacedSegments) {
      replacedSegments = true
      return rebuiltSegments
    }
    return ''
  })
}

function stripTranslationQualifier(inner: string): string {
  return inner.replace(/<Q\b[^>]*\bname\s*=\s*["']translation["'][^>]*?(?:\/>|>[\s\S]*?<\/Q>)/g, '')
}

function patchFeatureXmlElement(
  _fullMatch: string,
  rawAttrs: string,
  rawInner: string | undefined,
  patch: FeatureEditPatch,
  seqLen: number,
  circular: boolean,
): string {
  let nextAttrs = setOrRemoveXmlAttr(rawAttrs, 'name', patch.name.trim())
  nextAttrs = setOrRemoveXmlAttr(nextAttrs, 'type', patch.type.trim())
  const dirAttr = patch.direction === 1 ? '1' : patch.direction === -1 ? '2' : null
  nextAttrs = setOrRemoveXmlAttr(nextAttrs, 'directionality', dirAttr)

  let inner = rawInner ?? ''
  const firstSegmentMatch = /<Segment\b([^>]*?)(?:\/>|>[\s\S]*?<\/Segment>)/.exec(inner)
  const existingSegColor = firstSegmentMatch ? getXmlAttr(firstSegmentMatch[1], 'color') : undefined
  const normalizedColor = normalizeHexColor(patch.color) ?? existingSegColor ?? '#a6acb3'
  const ranges = toSnapGeneRanges(patch.start, patch.end, seqLen, circular)
  inner = rebuildFeatureSegments(inner, ranges, normalizedColor)

  // Keep <Q name="color"> synced if present.
  if (patch.color) {
    const colorVal = normalizeHexColor(patch.color) ?? patch.color
    inner = inner.replace(
      /(<Q\b[^>]*\bname\s*=\s*["']color["'][^>]*>)([\s\S]*?)(<\/Q>)/,
      (_m, open, qBody, close) => {
        if (/<V\b/.test(qBody)) {
          return `${open}${qBody.replace(/<V\b([^>]*?)\/>/, (_vm: string, vAttrs: string) => `<V${setOrRemoveXmlAttr(vAttrs, 'text', colorVal)}/>`)}${close}`
        }
        return `${open}<V text="${escapeXmlAttr(colorVal)}"/>${close}`
      },
    )
  }

  // Keep <Q name="label"> synced if present.
  inner = inner.replace(
    /(<Q\b[^>]*\bname\s*=\s*["']label["'][^>]*>)([\s\S]*?)(<\/Q>)/,
    (_m, open, qBody, close) => {
      const escaped = escapeXmlAttr(patch.name.trim())
      if (/<V\b/.test(qBody)) {
        let updatedFirst = false
        const nextBody = qBody.replace(/<V\b([^>]*?)\/>/g, (vm: string, vAttrs: string) => {
          if (updatedFirst) return vm
          updatedFirst = true
          return `<V${setOrRemoveXmlAttr(vAttrs, 'text', patch.name.trim())}/>`
        })
        return `${open}${nextBody}${close}`
      }
      return `${open}<V text="${escaped}"/>${close}`
    },
  )

  // Update, insert, or remove <Q name="note">.
  if (patch.note !== undefined) {
    const trimmedNote = patch.note.trim()
    const noteQRe = /<Q\b[^>]*\bname\s*=\s*["']note["'][^>]*?(?:\/>|>[\s\S]*?<\/Q>)/g
    if (trimmedNote) {
      const replacementNoteQ = `<Q name="note"><V text="${escapeXmlAttr(trimmedNote)}"/></Q>`
      if (noteQRe.test(inner)) {
        let replacedNote = false
        inner = inner.replace(noteQRe, () => {
          if (!replacedNote) {
            replacedNote = true
            return replacementNoteQ
          }
          return ''
        })
      } else {
        inner = `${inner}${replacementNoteQ}`
      }
    } else {
      inner = inner.replace(noteQRe, '')
    }
  }

  return `<Feature${nextAttrs}>${inner}</Feature>`
}

export interface SnapGeneFeatureSyncOp {
  deleted?: boolean
  start?: number
  end?: number
  locations?: Array<{ start: number; end: number }>
  direction?: 1 | -1 | 0
  clearTranslation?: boolean
  patch?: FeatureEditPatch
}

function syncFeatureXmlElement(
  fullMatch: string,
  rawAttrs: string,
  rawInner: string | undefined,
  op: SnapGeneFeatureSyncOp,
  seqLen: number,
  circular: boolean,
): string {
  if (op.deleted) return ''
  if (op.patch) {
    const patched = patchFeatureXmlElement(fullMatch, rawAttrs, rawInner, op.patch, seqLen, circular)
    return op.clearTranslation ? stripTranslationQualifier(patched) : patched
  }

  let nextAttrs = rawAttrs
  if (op.direction !== undefined) {
    const dirAttr = op.direction === 1 ? '1' : op.direction === -1 ? '2' : null
    nextAttrs = setOrRemoveXmlAttr(nextAttrs, 'directionality', dirAttr)
  }

  let inner = rawInner ?? ''
  if (op.locations && op.locations.length > 1) {
    const ranges = op.locations.flatMap((loc) =>
      toSnapGeneRanges(loc.start, loc.end, seqLen, circular),
    )
    inner = rebuildFeatureSegments(inner, ranges)
  } else if (op.start !== undefined && op.end !== undefined) {
    const ranges = toSnapGeneRanges(op.start, op.end, seqLen, circular)
    inner = rebuildFeatureSegments(inner, ranges)
  }

  if (op.clearTranslation) {
    inner = stripTranslationQualifier(inner)
  }

  if (rawInner === undefined && !inner) {
    return `<Feature${nextAttrs}/>`
  }
  return `<Feature${nextAttrs}>${inner}</Feature>`
}

type PacketTransformResult =
  | { action: 'copy' }
  | { action: 'drop' }
  | { action: 'replace'; payload: Uint8Array }

function rewriteSnapGenePackets(
  bytes: ArrayBuffer,
  transformPacket: (packetType: number, payload: Uint8Array) => PacketTransformResult,
): ArrayBuffer {
  const view = new DataView(bytes)
  const src = new Uint8Array(bytes)
  if (
    view.byteLength < 19 ||
    view.getUint8(0) !== 9 ||
    view.getUint32(1) !== 14 ||
    new TextDecoder().decode(src.subarray(5, 13)) !== 'SnapGene'
  ) {
    throw new Error('Invalid SnapGene header')
  }

  const chunks: Uint8Array[] = [src.subarray(0, 19)]
  for (let offset = 19; offset < view.byteLength; ) {
    if (offset + 5 > view.byteLength) {
      throw new Error('Truncated SnapGene packet header')
    }
    const packetType = view.getUint8(offset)
    const packetLen = view.getUint32(offset + 1)
    const payloadEnd = offset + 5 + packetLen
    if (payloadEnd > view.byteLength) {
      throw new Error('Truncated SnapGene packet payload')
    }

    const payload = src.subarray(offset + 5, payloadEnd)
    const res = transformPacket(packetType, payload)
    if (res.action === 'copy') {
      chunks.push(src.subarray(offset, payloadEnd))
    } else if (res.action === 'replace') {
      const packetBuf = new Uint8Array(5 + res.payload.byteLength)
      const packetView = new DataView(packetBuf.buffer)
      packetView.setUint8(0, packetType)
      packetView.setUint32(1, res.payload.byteLength)
      packetBuf.set(res.payload, 5)
      chunks.push(packetBuf)
    }

    offset = payloadEnd
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0)
  const out = new Uint8Array(totalLen)
  let writeOffset = 0
  for (const chunk of chunks) {
    out.set(chunk, writeOffset)
    writeOffset += chunk.byteLength
  }
  return out.buffer
}

/** Patch a single feature inside SnapGene packet type 10 while copying all other packets losslessly. */
export function patchSnapGeneFeaturePacket(
  bytes: ArrayBuffer,
  featureIndex: number,
  patch: FeatureEditPatch,
  seqLen: number,
  circular: boolean,
): ArrayBuffer {
  const decoder = new TextDecoder('utf-8')
  const encoder = new TextEncoder()
  let patchedPacket10 = false

  const out = rewriteSnapGenePackets(bytes, (packetType, payload) => {
    if (packetType !== 10 || patchedPacket10) {
      return { action: 'copy' }
    }
    const xml = decoder.decode(payload)
    const featureRe = /<Feature\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Feature>)/g
    let currentIdx = 0
    let foundFeature = false

    const nextXml = xml.replace(featureRe, (fullMatch, rawAttrs: string, rawInner?: string) => {
      if (currentIdx++ !== featureIndex) return fullMatch
      foundFeature = true
      return patchFeatureXmlElement(fullMatch, rawAttrs, rawInner, patch, seqLen, circular)
    })

    if (!foundFeature) {
      throw new Error(`SnapGene feature index ${featureIndex} not found in packet 10`)
    }

    patchedPacket10 = true
    return { action: 'replace', payload: encoder.encode(nextXml) }
  })

  if (!patchedPacket10) {
    throw new Error('SnapGene features packet (type 10) not found')
  }
  return out
}

/** Patch DNA sequence (Packet 0), features (Packet 10), and primer binding sites (Packet 5) in SnapGene .dna. */
export function patchSnapGeneSequenceAndFeatures(
  bytes: ArrayBuffer,
  nextSequence: string,
  featureOps: SnapGeneFeatureSyncOp[],
  circular: boolean,
  adjustPrimerRange?: (start0: number, end0: number) => { start: number; end: number } | null,
): ArrayBuffer {
  const decoder = new TextDecoder('utf-8')
  const encoder = new TextEncoder()
  const seqBytes = encoder.encode(nextSequence)
  let patchedPacket0 = false
  let patchedPacket10 = false

  const out = rewriteSnapGenePackets(bytes, (packetType, payload) => {
    if (packetType === 1) {
      throw new Error('Compressed SnapGene DNA packet (type 1) is not supported for editing')
    }
    if (packetType === 0 && !patchedPacket0) {
      if (payload.byteLength < 1) {
        throw new Error('Invalid SnapGene DNA packet payload')
      }
      const nextPayload = new Uint8Array(1 + seqBytes.byteLength)
      nextPayload[0] = payload[0]
      nextPayload.set(seqBytes, 1)
      patchedPacket0 = true
      return { action: 'replace', payload: nextPayload }
    }
    // Drop legacy enzyme site caches so SnapGene recomputes cutsites from the new DNA sequence.
    if (packetType === 2 || packetType === 3) {
      return { action: 'drop' }
    }
    if (packetType === 10 && !patchedPacket10) {
      const xml = decoder.decode(payload)
      const featureRe = /<Feature\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Feature>)/g
      let currentIdx = 0
      const nextXml = xml.replace(featureRe, (fullMatch, rawAttrs: string, rawInner?: string) => {
        const op = featureOps[currentIdx++]
        if (!op) return fullMatch
        return syncFeatureXmlElement(
          fullMatch,
          rawAttrs,
          rawInner,
          op,
          nextSequence.length,
          circular,
        )
      })
      patchedPacket10 = true
      return { action: 'replace', payload: encoder.encode(nextXml) }
    }
    if (packetType === 5 && adjustPrimerRange) {
      const xml = decoder.decode(payload)
      if (!/<BindingSite\b/.test(xml)) {
        return { action: 'copy' }
      }
      const nextXml = xml.replace(
        /<BindingSite\b([^>]*?)(?:\/>|>[\s\S]*?<\/BindingSite>)/g,
        (fullMatch, attrs: string) => {
          const loc = getXmlAttr(attrs, 'location')
          if (!loc) return fullMatch
          const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(loc.trim())
          if (!rangeMatch) return fullMatch
          const s1 = Number.parseInt(rangeMatch[1], 10)
          const e1 = Number.parseInt(rangeMatch[2], 10)
          const adjusted = adjustPrimerRange(s1 - 1, e1 - 1)
          if (!adjusted) return ''
          const nextAttrs = setOrRemoveXmlAttr(attrs, 'location', `${adjusted.start + 1}-${adjusted.end + 1}`)
          return fullMatch.endsWith('/>')
            ? `<BindingSite${nextAttrs}/>`
            : fullMatch.replace(`<BindingSite${attrs}`, `<BindingSite${nextAttrs}`)
        },
      )
      return nextXml === xml
        ? { action: 'copy' }
        : { action: 'replace', payload: encoder.encode(nextXml) }
    }
    return { action: 'copy' }
  })

  if (!patchedPacket0) {
    throw new Error('SnapGene DNA packet (type 0) not found')
  }
  return out
}
