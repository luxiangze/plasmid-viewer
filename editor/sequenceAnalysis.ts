import { getRangeSpan } from './mapGeometry'
import { normalizeAnnotationList, type FeatureLike } from './palette'

const IUPAC_COMPLEMENT: Record<string, string> = {
  A: 'T',
  T: 'A',
  U: 'A',
  C: 'G',
  G: 'C',
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  N: 'N',
}

const CODON_TABLE: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
}

export interface SelectionMetrics {
  length: number
  gcPercent: number
  tmCelsius: number | null
}

export type ParsedCoordinate =
  | { kind: 'caret'; position: number }
  | { kind: 'range'; start: number; end: number }

export type StableFeature = FeatureLike & { id: string }

/** Extract uppercase 0-based inclusive DNA slice, supporting circular origin wrap-around. */
export function extractSubsequence(
  sequence: string,
  start: number,
  end: number,
  circular: boolean,
): string {
  const seqLen = sequence.length
  if (!seqLen || start < 0 || end < 0 || start >= seqLen || end >= seqLen) return ''
  if (start <= end) {
    return sequence.slice(start, end + 1).toUpperCase()
  }
  if (circular) {
    return (sequence.slice(start) + sequence.slice(0, end + 1)).toUpperCase()
  }
  return ''
}

/** Return the IUPAC reverse-complement DNA sequence. */
export function reverseComplement(dna: string): string {
  let out = ''
  for (let i = dna.length - 1; i >= 0; i--) {
    const ch = dna[i].toUpperCase()
    out += IUPAC_COMPLEMENT[ch] ?? ch
  }
  return out
}

/** Translate DNA sequence into 1-letter amino acids using the standard genetic code. */
export function translateDna(dna: string, codonStart = 1): string {
  const offset = Math.max(0, Math.floor(codonStart) - 1)
  const norm = dna.toUpperCase().replaceAll('U', 'T')
  let protein = ''
  for (let i = offset; i + 2 < norm.length; i += 3) {
    const codon = norm.slice(i, i + 3)
    protein += CODON_TABLE[codon] ?? 'X'
  }
  return protein
}

/** Compute length, GC%, and basic oligo Tm (8-60 bp A/T/G/C) for a selected span. */
export function computeSelectionMetrics(
  sequence: string,
  start: number,
  end: number,
  circular: boolean,
): SelectionMetrics | null {
  const sub = extractSubsequence(sequence, start, end, circular)
  if (!sub.length) return null

  let a = 0
  let t = 0
  let g = 0
  let c = 0
  for (let i = 0; i < sub.length; i++) {
    const base = sub[i]
    if (base === 'A') a++
    else if (base === 'T' || base === 'U') t++
    else if (base === 'G') g++
    else if (base === 'C') c++
  }

  const valid = a + t + g + c
  const gcPercent = valid > 0 ? Math.round(((g + c) / valid) * 1000) / 10 : 0

  let tmCelsius: number | null = null
  if (sub.length >= 8 && sub.length <= 60 && valid === sub.length) {
    const rawTm =
      sub.length < 14
        ? 2 * (a + t) + 4 * (g + c)
        : 64.9 + (41 * (g + c - 16.4)) / sub.length
    tmCelsius = Math.round(rawTm * 10) / 10
  }

  return {
    length: sub.length,
    gcPercent,
    tmCelsius,
  }
}

/** Parse a 1-based coordinate (e.g. `1500`) or range (e.g. `1046..1906`, `1046-1906`). */
export function parseCoordinateInput(
  raw: string,
  seqLen: number,
  circular: boolean,
): ParsedCoordinate | null {
  if (seqLen <= 0) return null
  const cleaned = raw.trim().replaceAll(',', '').replace(/\s*bp$/i, '').trim()
  if (!cleaned) return null

  const singleMatch = /^(\d+)$/.exec(cleaned)
  if (singleMatch) {
    const pos = Number(singleMatch[1])
    if (!Number.isInteger(pos) || pos < 1 || pos > seqLen) return null
    return { kind: 'caret', position: pos - 1 }
  }

  const rangeMatch = /^(\d+)\s*(?:\.\.|-|:|\s)\s*(\d+)$/.exec(cleaned)
  if (rangeMatch) {
    const start1 = Number(rangeMatch[1])
    const end1 = Number(rangeMatch[2])
    if (
      !Number.isInteger(start1) ||
      !Number.isInteger(end1) ||
      start1 < 1 ||
      end1 < 1 ||
      start1 > seqLen ||
      end1 > seqLen
    ) {
      return null
    }
    if (!circular && start1 > end1) return null
    return { kind: 'range', start: start1 - 1, end: end1 - 1 }
  }

  return null
}

/** Normalize features into shallow copies each guaranteed to have a stable string id. */
export function assignStableFeatureIds(
  features: FeatureLike[] | Record<string, FeatureLike> | undefined | null,
): StableFeature[] {
  return normalizeAnnotationList(features).map((feature, idx) => {
    const id = feature.id != null && String(feature.id).trim() ? String(feature.id) : `feat-${idx}`
    return { ...feature, id }
  })
}

/** True when the feature is a `source` annotation spanning at least 95% of the sequence. */
export function isFullLengthSourceFeature(
  feature: FeatureLike,
  seqLen: number,
  circular: boolean,
): boolean {
  if ((feature.type || '').toLowerCase() !== 'source' || seqLen <= 0) return false
  return getRangeSpan(feature.start, feature.end, seqLen, circular) / seqLen >= 0.95
}

function noteToStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v ?? '').trim()).filter(Boolean)
  }
  if (raw == null) return []
  const s = String(raw).trim()
  return s ? [s] : []
}

/** Extract annotated `/translation` or translate a `CDS` feature sequence cleanly. */
export function getFeatureProteinSequence(
  feature: FeatureLike,
  sequence: string,
  circular: boolean,
): { sequence: string; fromAnnotation: boolean } | null {
  const annotated = noteToStringList(feature.notes?.translation).join('').replace(/\s+/g, '')
  if (annotated) {
    return { sequence: annotated, fromAnnotation: true }
  }

  if ((feature.type || '').toLowerCase() !== 'cds') return null
  const rawDna = extractSubsequence(sequence, feature.start, feature.end, circular)
  if (rawDna.length < 3) return null

  const isReverse = feature.forward === false || feature.strand === -1
  const codingDna = isReverse ? reverseComplement(rawDna) : rawDna
  const codonStartRaw = noteToStringList(feature.notes?.codon_start)[0]
  const codonStart = codonStartRaw ? Math.max(1, Number.parseInt(codonStartRaw, 10) || 1) : 1

  let translated = translateDna(codingDna, codonStart)
  if (translated.endsWith('*')) {
    translated = translated.slice(0, -1)
  }
  return translated ? { sequence: translated, fromAnnotation: false } : null
}

/** Extract sorted non-empty qualifier key/value entries from `feature.notes`. */
export function formatQualifierEntries(
  notes: Record<string, unknown> | undefined,
): Array<{ key: string; values: string[] }> {
  if (!notes) return []
  const entries: Array<{ key: string; values: string[] }> = []
  for (const key of Object.keys(notes).sort((a, b) => a.localeCompare(b))) {
    const values = noteToStringList(notes[key])
    if (values.length > 0) {
      entries.push({ key, values })
    }
  }
  return entries
}
