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

function patchFeatureXmlElement(
  fullMatch: string,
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

  // Inspect first Segment to preserve non-range attributes such as `type` and existing `color`.
  const segmentRe = /<Segment\b([^>]*?)(?:\/>|>[\s\S]*?<\/Segment>)/g
  const firstSegmentMatch = /<Segment\b([^>]*?)(?:\/>|>[\s\S]*?<\/Segment>)/.exec(inner)
  const existingSegAttrs = firstSegmentMatch?.[1] ?? ' type="standard"'
  const existingSegColor = getXmlAttr(existingSegAttrs, 'color')
  const normalizedColor = normalizeHexColor(patch.color) ?? existingSegColor ?? '#a6acb3'

  let baseSegAttrs = setOrRemoveXmlAttr(existingSegAttrs, 'color', normalizedColor)
  if (!getXmlAttr(baseSegAttrs, 'type')) {
    baseSegAttrs = setOrRemoveXmlAttr(baseSegAttrs, 'type', 'standard')
  }

  const ranges: Array<[number, number]> =
    circular && patch.start > patch.end
      ? [
          [patch.start + 1, seqLen],
          [1, patch.end + 1],
        ]
      : [[patch.start + 1, patch.end + 1]]

  const rebuiltSegments = ranges
    .map(([s1, e1]) => `<Segment${setOrRemoveXmlAttr(baseSegAttrs, 'range', `${s1}-${e1}`)}/>`)
    .join('')

  if (firstSegmentMatch) {
    let replacedSegments = false
    inner = inner.replace(segmentRe, () => {
      if (!replacedSegments) {
        replacedSegments = true
        return rebuiltSegments
      }
      return ''
    })
  } else {
    inner = `${rebuiltSegments}${inner}`
  }

  // Keep <Q name="color"> synced if present.
  if (patch.color) {
    const colorVal = normalizeHexColor(patch.color) ?? patch.color
    inner = inner.replace(
      /(<Q\b[^>]*\bname\s*=\s*["']color["'][^>]*>)([\s\S]*?)(<\/Q>)/,
      (_m, open, qBody, close) => {
        if (/<V\b/.test(qBody)) {
          return `${open}${qBody.replace(/<V\b([^>]*?)\/>/, (_vm, vAttrs) => `<V${setOrRemoveXmlAttr(vAttrs, 'text', colorVal)}/>`)}${close}`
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

/** Patch a single feature inside SnapGene packet type 10 while copying all other packets losslessly. */
export function patchSnapGeneFeaturePacket(
  bytes: ArrayBuffer,
  featureIndex: number,
  patch: FeatureEditPatch,
  seqLen: number,
  circular: boolean,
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
  let patchedPacket10 = false
  const decoder = new TextDecoder('utf-8')
  const encoder = new TextEncoder()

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

    if (packetType === 10 && !patchedPacket10) {
      const xml = decoder.decode(src.subarray(offset + 5, payloadEnd))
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

      const nextPayload = encoder.encode(nextXml)
      const packetBuf = new Uint8Array(5 + nextPayload.byteLength)
      const packetView = new DataView(packetBuf.buffer)
      packetView.setUint8(0, 10)
      packetView.setUint32(1, nextPayload.byteLength)
      packetBuf.set(nextPayload, 5)
      chunks.push(packetBuf)
      patchedPacket10 = true
    } else {
      chunks.push(src.subarray(offset, payloadEnd))
    }

    offset = payloadEnd
  }

  if (!patchedPacket10) {
    throw new Error('SnapGene features packet (type 10) not found')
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
