import {
  adjustRangeToDeletionOfAnotherRange,
  adjustRangeToInsert,
  flipContainedRange,
  getOverlapsOfPotentiallyCircularRanges,
  isRangeWithinRange,
} from '@teselagen/range-utils'
import { getRangeSpan, resolveDirection } from './mapGeometry'
import { normalizeAnnotationList, type FeatureLike } from './palette'
import {
  extractSubsequence,
  isFullLengthSourceFeature,
  reverseComplement,
  type StableFeature,
} from './sequenceAnalysis'

export type SequenceEditOp =
  | { kind: 'insert'; position: number; sequence: string }
  | { kind: 'delete'; start: number; end: number }
  | {
      kind: 'replace'
      start: number
      end: number
      sequence: string
      preserveFeatureId?: string
    }
  | { kind: 'reverseComplement'; start: number; end: number }

export interface DnaValidationResult {
  sequence: string
  invalidChars: string[]
  hasFastaHeader: boolean
}

export interface FeatureSyncRecord {
  oldIndex: number
  feature: StableFeature | null
  coordsChanged: boolean
  directionFlipped: boolean
  clearTranslation: boolean
}

export interface SequenceEditResult {
  sequence: string
  size: number
  features: StableFeature[]
  primers?: FeatureLike[]
  syncRecords: FeatureSyncRecord[]
  removedFeatureCount: number
  adjustedFeatureCount: number
  nextSelection: { start: number; end: number }
  nextCaret: number
}

interface Range {
  start: number
  end: number
}

type FeatureWithLocations = StableFeature & {
  locations?: Range[]
}

const VALID_IUPAC_DNA_RE = /^[ACGTURYSWKMBDHVN]$/i

/** Parse FASTA headers, whitespace, and position digits out of DNA input and list invalid chars. */
export function parseAndValidateDnaInput(raw: string): DnaValidationResult {
  const hasFastaHeader = /^>.*$/m.test(raw)
  const withoutHeaders = raw.replace(/^>[^\r\n]*(?:\r?\n|$)/gm, '')
  const compact = withoutHeaders.replace(/[\s0-9]+/g, '')

  const invalidSet = new Set<string>()
  let cleaned = ''
  for (const ch of compact) {
    if (VALID_IUPAC_DNA_RE.test(ch)) {
      cleaned += ch.toUpperCase()
    } else {
      invalidSet.add(ch)
    }
  }

  return {
    sequence: cleaned,
    invalidChars: [...invalidSet],
    hasFastaHeader,
  }
}

/** Normalize inserted bases to match the dominant case of the host sequence. */
export function matchSequenceCase(insertSeq: string, referenceSeq: string): string {
  let lower = 0
  let upper = 0
  const maxSample = Math.min(referenceSeq.length, 400)
  for (let i = 0; i < maxSample && lower + upper < 200; i++) {
    const code = referenceSeq.charCodeAt(i)
    if (code >= 97 && code <= 122) lower++
    else if (code >= 65 && code <= 90) upper++
  }
  return lower > upper ? insertSeq.toLowerCase() : insertSeq.toUpperCase()
}

function validateOp(op: SequenceEditOp, seqLen: number, circular: boolean) {
  if (seqLen <= 0) {
    throw new Error('EMPTY_SEQUENCE')
  }
  if (op.kind === 'insert') {
    if (!Number.isInteger(op.position) || op.position < 0 || op.position > seqLen) {
      throw new Error('INVALID_RANGE')
    }
    return
  }
  if (
    !Number.isInteger(op.start) ||
    !Number.isInteger(op.end) ||
    op.start < 0 ||
    op.end < 0 ||
    op.start >= seqLen ||
    op.end >= seqLen ||
    (!circular && op.start > op.end)
  ) {
    throw new Error('INVALID_RANGE')
  }
}

function toRange(raw: unknown): Range | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<Range>
  if (typeof r.start !== 'number' || typeof r.end !== 'number') return null
  return { start: r.start, end: r.end }
}

// Wrap range-utils helpers with defensive shallow clones because adjustRangeToDeletionOfAnotherRange
// mutates rangeToBeAdjusted in-place when there is no overlap.
function pureAdjustDelete(range: Range, delRange: Range, seqLen: number): Range | null {
  return toRange(
    adjustRangeToDeletionOfAnotherRange(
      { start: range.start, end: range.end },
      { start: delRange.start, end: delRange.end },
      seqLen,
    ),
  )
}

function pureAdjustInsert(range: Range, insertPos: number, insertLen: number): Range {
  return toRange(
    adjustRangeToInsert({ start: range.start, end: range.end }, insertPos, insertLen),
  )!
}

function pureFlipContained(range: Range, outerRange: Range, seqLen: number): Range | null {
  return toRange(
    flipContainedRange(
      { start: range.start, end: range.end },
      { start: outerRange.start, end: outerRange.end },
      seqLen,
    ),
  )
}

function flipDirectionMeta(direction: 1 | -1 | 0): {
  strand: 1 | -1
  forward: boolean
  arrowheadType: 'TOP' | 'BOTTOM' | 'NONE'
  flipped: boolean
} {
  if (direction === 1) {
    return { strand: -1, forward: false, arrowheadType: 'BOTTOM', flipped: true }
  }
  if (direction === -1) {
    return { strand: 1, forward: true, arrowheadType: 'TOP', flipped: true }
  }
  return { strand: 1, forward: true, arrowheadType: 'NONE', flipped: false }
}

function stripTranslationNote(
  notes: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!notes || !('translation' in notes)) return notes
  const next = { ...notes }
  delete next.translation
  return next
}

function adjustSingleRangeForReplaceOrDelete(
  range: Range,
  seqLen: number,
  delRange: Range,
  insertPos: number,
  insertLen: number,
): Range | null {
  const afterDelete = pureAdjustDelete(range, delRange, seqLen)
  if (!afterDelete) return null
  if (insertLen <= 0) return afterDelete
  return pureAdjustInsert(afterDelete, insertPos, insertLen)
}

function adjustLocationsSameOp(
  locations: Range[] | undefined,
  adjustOne: (r: Range) => Range | null,
): Range[] | undefined {
  if (!locations || locations.length <= 1) return undefined
  const nextLocs = locations.map(adjustOne).filter((r): r is Range => Boolean(r))
  return nextLocs.length > 0 ? nextLocs : []
}

function rangesEqual(a: Range[] | undefined, b: Range[] | undefined): boolean {
  if (!a && !b) return true
  if (!a || !b || a.length !== b.length) return false
  return a.every((r, i) => r.start === b[i].start && r.end === b[i].end)
}

/** Adjust an arbitrary 0-based inclusive range (feature location or primer binding site) for an edit op. */
export function adjustRangeForOp(
  range: { start: number; end: number },
  seqLen: number,
  circular: boolean,
  op: SequenceEditOp,
): { start: number; end: number } | null {
  validateOp(op, seqLen, circular)

  if (op.kind === 'insert') {
    if (!op.sequence.length) return { start: range.start, end: range.end }
    return pureAdjustInsert(range, op.position, op.sequence.length)
  }

  if (op.kind === 'delete') {
    const deletedLen = getRangeSpan(op.start, op.end, seqLen, circular)
    if (deletedLen >= seqLen) return null
    return pureAdjustDelete(range, { start: op.start, end: op.end }, seqLen)
  }

  if (op.kind === 'replace') {
    if (!op.sequence.length) {
      return adjustRangeForOp(range, seqLen, circular, {
        kind: 'delete',
        start: op.start,
        end: op.end,
      })
    }
    const deletedLen = getRangeSpan(op.start, op.end, seqLen, circular)
    if (op.sequence.length === deletedLen) {
      return { start: range.start, end: range.end }
    }
    if (deletedLen >= seqLen) {
      return isRangeWithinRange(range, { start: op.start, end: op.end }, seqLen)
        ? { start: 0, end: op.sequence.length - 1 }
        : null
    }
    const insertPos = circular && op.start > op.end ? 0 : op.start
    return adjustSingleRangeForReplaceOrDelete(
      range,
      seqLen,
      { start: op.start, end: op.end },
      insertPos,
      op.sequence.length,
    )
  }

  // reverseComplement
  const outer: Range = { start: op.start, end: op.end }
  if (isRangeWithinRange(range, outer, seqLen)) {
    return pureFlipContained(range, outer, seqLen)
  }
  return { start: range.start, end: range.end }
}

function buildSameLengthReplacedSequence(
  seq: string,
  start: number,
  end: number,
  replacement: string,
  circular: boolean,
): string {
  if (start <= end) {
    return seq.slice(0, start) + replacement + seq.slice(end + 1)
  }
  if (!circular) {
    throw new Error('INVALID_RANGE')
  }
  const tailLen = seq.length - start
  return replacement.slice(tailLen) + seq.slice(end + 1, start) + replacement.slice(0, tailLen)
}

function adjustPrimersList(
  rawPrimers: FeatureLike[] | Record<string, FeatureLike> | undefined,
  seqLen: number,
  circular: boolean,
  op: SequenceEditOp,
): FeatureLike[] | undefined {
  if (!rawPrimers) return undefined
  const primers = normalizeAnnotationList(rawPrimers)
  const nextPrimers: FeatureLike[] = []
  for (const primer of primers) {
    if (op.kind === 'reverseComplement') {
      const outer: Range = { start: op.start, end: op.end }
      if (isRangeWithinRange(primer, outer, seqLen)) {
        const flippedRange = pureFlipContained(primer, outer, seqLen)
        if (!flippedRange) continue
        const dirMeta = flipDirectionMeta(resolveDirection(primer))
        nextPrimers.push({
          ...primer,
          start: flippedRange.start,
          end: flippedRange.end,
          ...(dirMeta.flipped
            ? {
                strand: dirMeta.strand,
                forward: dirMeta.forward,
                arrowheadType: dirMeta.arrowheadType,
              }
            : {}),
        })
      } else {
        nextPrimers.push({ ...primer })
      }
      continue
    }
    const nextRange = adjustRangeForOp(primer, seqLen, circular, op)
    if (!nextRange) continue
    nextPrimers.push({ ...primer, start: nextRange.start, end: nextRange.end })
  }
  return nextPrimers
}

/** Apply a sequence edit operation and synchronously adjust all features and primers. */
export function applySequenceEdit(
  record: {
    sequence: string
    circular?: boolean
    features: StableFeature[]
    primers?: FeatureLike[] | Record<string, FeatureLike>
  },
  op: SequenceEditOp,
): SequenceEditResult {
  const seq = record.sequence
  const seqLen = seq.length
  const circular = Boolean(record.circular)
  validateOp(op, seqLen, circular)

  const inputFeatures = record.features as FeatureWithLocations[]
  const syncRecords: FeatureSyncRecord[] = []
  const nextFeatures: StableFeature[] = []
  let removedFeatureCount = 0
  let adjustedFeatureCount = 0

  if (op.kind === 'insert') {
    const ins = matchSequenceCase(op.sequence, seq)
    const nextSeq = seq.slice(0, op.position) + ins + seq.slice(op.position)
    const nextLen = nextSeq.length

    inputFeatures.forEach((f, oldIndex) => {
      if (!ins.length) {
        nextFeatures.push({ ...f })
        syncRecords.push({
          oldIndex,
          feature: nextFeatures[nextFeatures.length - 1],
          coordsChanged: false,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      if (isFullLengthSourceFeature(f, seqLen, circular)) {
        const updated: FeatureWithLocations = {
          ...f,
          start: 0,
          end: nextLen - 1,
        }
        delete updated.locations
        const coordsChanged =
          updated.start !== f.start || updated.end !== f.end || Boolean(f.locations?.length)
        if (coordsChanged) adjustedFeatureCount++
        nextFeatures.push(updated)
        syncRecords.push({
          oldIndex,
          feature: updated,
          coordsChanged,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      const oldSpan = getRangeSpan(f.start, f.end, seqLen, circular)
      const adjusted = pureAdjustInsert(f, op.position, ins.length)
      const nextLocs = adjustLocationsSameOp(f.locations, (loc) =>
        pureAdjustInsert(loc, op.position, ins.length),
      )
      const nextStart = nextLocs && nextLocs.length > 1 ? nextLocs[0].start : adjusted.start
      const nextEnd =
        nextLocs && nextLocs.length > 1 ? nextLocs[nextLocs.length - 1].end : adjusted.end

      const newSpan = getRangeSpan(nextStart, nextEnd, nextLen, circular)
      const clearTranslation = newSpan > oldSpan && Boolean(f.notes?.translation)
      const updated: FeatureWithLocations = {
        ...f,
        start: nextStart,
        end: nextEnd,
        ...(clearTranslation ? { notes: stripTranslationNote(f.notes) } : {}),
      }
      if (nextLocs && nextLocs.length > 1) {
        updated.locations = nextLocs
      } else {
        delete updated.locations
      }

      const coordsChanged =
        updated.start !== f.start ||
        updated.end !== f.end ||
        !rangesEqual(updated.locations, f.locations?.length && f.locations.length > 1 ? f.locations : undefined)
      if (coordsChanged) adjustedFeatureCount++
      nextFeatures.push(updated)
      syncRecords.push({
        oldIndex,
        feature: updated,
        coordsChanged,
        directionFlipped: false,
        clearTranslation,
      })
    })

    const nextSelection =
      ins.length > 0 ? { start: op.position, end: op.position + ins.length - 1 } : { start: -1, end: -1 }
    const nextCaret = op.position + ins.length

    return {
      sequence: nextSeq,
      size: nextLen,
      features: nextFeatures,
      ...(record.primers ? { primers: adjustPrimersList(record.primers, seqLen, circular, op) } : {}),
      syncRecords,
      removedFeatureCount,
      adjustedFeatureCount,
      nextSelection,
      nextCaret,
    }
  }

  if (op.kind === 'delete') {
    const deletedLen = getRangeSpan(op.start, op.end, seqLen, circular)
    if (deletedLen >= seqLen) {
      throw new Error('EMPTY_SEQUENCE')
    }
    const nextSeq =
      op.start <= op.end
        ? seq.slice(0, op.start) + seq.slice(op.end + 1)
        : seq.slice(op.end + 1, op.start)
    const nextLen = nextSeq.length
    const delRange: Range = { start: op.start, end: op.end }

    inputFeatures.forEach((f, oldIndex) => {
      if (isFullLengthSourceFeature(f, seqLen, circular)) {
        const updated: FeatureWithLocations = {
          ...f,
          start: 0,
          end: nextLen - 1,
        }
        delete updated.locations
        const coordsChanged =
          updated.start !== f.start || updated.end !== f.end || Boolean(f.locations?.length)
        if (coordsChanged) adjustedFeatureCount++
        nextFeatures.push(updated)
        syncRecords.push({
          oldIndex,
          feature: updated,
          coordsChanged,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      const overlaps = getOverlapsOfPotentiallyCircularRanges(f, delRange, seqLen).length > 0
      const adjusted = pureAdjustDelete(f, delRange, seqLen)
      const nextLocs = adjustLocationsSameOp(f.locations, (loc) =>
        pureAdjustDelete(loc, delRange, seqLen),
      )

      if (!adjusted || (nextLocs && nextLocs.length === 0)) {
        removedFeatureCount++
        syncRecords.push({
          oldIndex,
          feature: null,
          coordsChanged: true,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      const nextStart = nextLocs && nextLocs.length > 1 ? nextLocs[0].start : adjusted.start
      const nextEnd =
        nextLocs && nextLocs.length > 1 ? nextLocs[nextLocs.length - 1].end : adjusted.end
      const clearTranslation = overlaps && Boolean(f.notes?.translation)
      const updated: FeatureWithLocations = {
        ...f,
        start: nextStart,
        end: nextEnd,
        ...(clearTranslation ? { notes: stripTranslationNote(f.notes) } : {}),
      }
      if (nextLocs && nextLocs.length > 1) {
        updated.locations = nextLocs
      } else {
        delete updated.locations
      }

      const coordsChanged =
        updated.start !== f.start ||
        updated.end !== f.end ||
        !rangesEqual(updated.locations, f.locations?.length && f.locations.length > 1 ? f.locations : undefined)
      if (coordsChanged) adjustedFeatureCount++
      nextFeatures.push(updated)
      syncRecords.push({
        oldIndex,
        feature: updated,
        coordsChanged,
        directionFlipped: false,
        clearTranslation,
      })
    })

    const nextCaret = op.start > op.end ? 0 : Math.min(op.start, nextLen)

    return {
      sequence: nextSeq,
      size: nextLen,
      features: nextFeatures,
      ...(record.primers ? { primers: adjustPrimersList(record.primers, seqLen, circular, op) } : {}),
      syncRecords,
      removedFeatureCount,
      adjustedFeatureCount,
      nextSelection: { start: -1, end: -1 },
      nextCaret,
    }
  }

  if (op.kind === 'replace') {
    if (op.sequence.length === 0) {
      return applySequenceEdit(record, {
        kind: 'delete',
        start: op.start,
        end: op.end,
      })
    }

    const ins = matchSequenceCase(op.sequence, seq)
    const deletedLen = getRangeSpan(op.start, op.end, seqLen, circular)
    const delRange: Range = { start: op.start, end: op.end }

    // Case 1: same-length substitution preserves all coordinates; clear stale translations on overlapped features.
    if (ins.length === deletedLen) {
      const nextSeq = buildSameLengthReplacedSequence(seq, op.start, op.end, ins, circular)
      inputFeatures.forEach((f, oldIndex) => {
        const overlaps = getOverlapsOfPotentiallyCircularRanges(f, delRange, seqLen).length > 0
        const clearTranslation = overlaps && Boolean(f.notes?.translation)
        const updated: FeatureWithLocations = clearTranslation
          ? { ...f, notes: stripTranslationNote(f.notes) }
          : { ...f }
        nextFeatures.push(updated)
        syncRecords.push({
          oldIndex,
          feature: updated,
          coordsChanged: false,
          directionFlipped: false,
          clearTranslation,
        })
      })

      return {
        sequence: nextSeq,
        size: nextSeq.length,
        features: nextFeatures,
        ...(record.primers
          ? { primers: adjustPrimersList(record.primers, seqLen, circular, op) }
          : {}),
        syncRecords,
        removedFeatureCount: 0,
        adjustedFeatureCount: 0,
        nextSelection: { start: op.start, end: op.end },
        nextCaret: op.start <= op.end ? op.end + 1 : -1,
      }
    }

    // Case 2: length-changing replacement.
    const wrapping = circular && op.start > op.end
    const nextSeq = wrapping
      ? ins + seq.slice(op.end + 1, op.start)
      : seq.slice(0, op.start) + ins + seq.slice(op.end + 1)
    const nextLen = nextSeq.length
    const insertPos = wrapping ? 0 : op.start
    const newRange: Range = { start: insertPos, end: insertPos + ins.length - 1 }

    inputFeatures.forEach((f, oldIndex) => {
      const isPreserved =
        (op.preserveFeatureId && f.id === op.preserveFeatureId) ||
        (f.start === op.start && f.end === op.end)

      if (isPreserved) {
        const clearTranslation = Boolean(f.notes?.translation)
        const updated: FeatureWithLocations = {
          ...f,
          start: newRange.start,
          end: newRange.end,
          ...(clearTranslation ? { notes: stripTranslationNote(f.notes) } : {}),
        }
        delete updated.locations
        const coordsChanged =
          updated.start !== f.start || updated.end !== f.end || Boolean(f.locations?.length)
        if (coordsChanged) adjustedFeatureCount++
        nextFeatures.push(updated)
        syncRecords.push({
          oldIndex,
          feature: updated,
          coordsChanged,
          directionFlipped: false,
          clearTranslation,
        })
        return
      }

      if (isFullLengthSourceFeature(f, seqLen, circular)) {
        const updated: FeatureWithLocations = {
          ...f,
          start: 0,
          end: nextLen - 1,
        }
        delete updated.locations
        const coordsChanged =
          updated.start !== f.start || updated.end !== f.end || Boolean(f.locations?.length)
        if (coordsChanged) adjustedFeatureCount++
        nextFeatures.push(updated)
        syncRecords.push({
          oldIndex,
          feature: updated,
          coordsChanged,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      if (deletedLen >= seqLen) {
        removedFeatureCount++
        syncRecords.push({
          oldIndex,
          feature: null,
          coordsChanged: true,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      const overlaps = getOverlapsOfPotentiallyCircularRanges(f, delRange, seqLen).length > 0
      const adjusted = adjustSingleRangeForReplaceOrDelete(
        f,
        seqLen,
        delRange,
        insertPos,
        ins.length,
      )
      const nextLocs = adjustLocationsSameOp(f.locations, (loc) =>
        adjustSingleRangeForReplaceOrDelete(loc, seqLen, delRange, insertPos, ins.length),
      )

      if (!adjusted || (nextLocs && nextLocs.length === 0)) {
        removedFeatureCount++
        syncRecords.push({
          oldIndex,
          feature: null,
          coordsChanged: true,
          directionFlipped: false,
          clearTranslation: false,
        })
        return
      }

      const nextStart = nextLocs && nextLocs.length > 1 ? nextLocs[0].start : adjusted.start
      const nextEnd =
        nextLocs && nextLocs.length > 1 ? nextLocs[nextLocs.length - 1].end : adjusted.end
      const clearTranslation = overlaps && Boolean(f.notes?.translation)
      const updated: FeatureWithLocations = {
        ...f,
        start: nextStart,
        end: nextEnd,
        ...(clearTranslation ? { notes: stripTranslationNote(f.notes) } : {}),
      }
      if (nextLocs && nextLocs.length > 1) {
        updated.locations = nextLocs
      } else {
        delete updated.locations
      }

      const coordsChanged =
        updated.start !== f.start ||
        updated.end !== f.end ||
        !rangesEqual(updated.locations, f.locations?.length && f.locations.length > 1 ? f.locations : undefined)
      if (coordsChanged) adjustedFeatureCount++
      nextFeatures.push(updated)
      syncRecords.push({
        oldIndex,
        feature: updated,
        coordsChanged,
        directionFlipped: false,
        clearTranslation,
      })
    })

    return {
      sequence: nextSeq,
      size: nextLen,
      features: nextFeatures,
      ...(record.primers
        ? { primers: adjustPrimersList(record.primers, seqLen, circular, op) }
        : {}),
      syncRecords,
      removedFeatureCount,
      adjustedFeatureCount,
      nextSelection: newRange,
      nextCaret: newRange.end + 1,
    }
  }

  // Reverse-complement selection
  const sub = extractSubsequence(seq, op.start, op.end, circular)
  const rc = matchSequenceCase(reverseComplement(sub), seq)
  const nextSeq = buildSameLengthReplacedSequence(seq, op.start, op.end, rc, circular)
  const outer: Range = { start: op.start, end: op.end }

  inputFeatures.forEach((f, oldIndex) => {
    const contained = isRangeWithinRange(f, outer, seqLen)
    if (contained) {
      const flippedRange = pureFlipContained(f, outer, seqLen)!
      const nextLocs =
        f.locations && f.locations.length > 1
          ? f.locations
              .map((loc) => pureFlipContained(loc, outer, seqLen))
              .filter((r): r is Range => Boolean(r))
              .reverse()
          : undefined
      const dirMeta = flipDirectionMeta(resolveDirection(f))
      const clearTranslation = Boolean(f.notes?.translation)

      const updated: FeatureWithLocations = {
        ...f,
        start: flippedRange.start,
        end: flippedRange.end,
        ...(dirMeta.flipped
          ? {
              strand: dirMeta.strand,
              forward: dirMeta.forward,
              arrowheadType: dirMeta.arrowheadType,
            }
          : {}),
        ...(clearTranslation ? { notes: stripTranslationNote(f.notes) } : {}),
      }
      if (nextLocs && nextLocs.length > 1) {
        updated.locations = nextLocs
      } else {
        delete updated.locations
      }

      const coordsChanged =
        updated.start !== f.start ||
        updated.end !== f.end ||
        !rangesEqual(updated.locations, f.locations?.length && f.locations.length > 1 ? f.locations : undefined)
      if (coordsChanged || dirMeta.flipped) adjustedFeatureCount++
      nextFeatures.push(updated)
      syncRecords.push({
        oldIndex,
        feature: updated,
        coordsChanged,
        directionFlipped: dirMeta.flipped,
        clearTranslation,
      })
      return
    }

    const overlaps = getOverlapsOfPotentiallyCircularRanges(f, outer, seqLen).length > 0
    const clearTranslation = overlaps && Boolean(f.notes?.translation)
    const updated: FeatureWithLocations = clearTranslation
      ? { ...f, notes: stripTranslationNote(f.notes) }
      : { ...f }
    nextFeatures.push(updated)
    syncRecords.push({
      oldIndex,
      feature: updated,
      coordsChanged: false,
      directionFlipped: false,
      clearTranslation,
    })
  })

  return {
    sequence: nextSeq,
    size: nextSeq.length,
    features: nextFeatures,
    ...(record.primers
      ? { primers: adjustPrimersList(record.primers, seqLen, circular, op) }
      : {}),
    syncRecords,
    removedFeatureCount: 0,
    adjustedFeatureCount,
    nextSelection: { start: op.start, end: op.end },
    nextCaret: -1,
  }
}
