import type { EditorContent, EditorSession } from 'orca/frame'
import { genbankToJson, snapgeneToJson } from '@teselagen/bio-parsers'
import { createVectorEditor } from '@teselagen/ove'
import '@teselagen/ove/ove.css'
import './style.css'
import {
  COMMON_FEATURE_TYPES,
  FEATURE_COLOR_PRESETS,
  applyFeaturePatch,
  patchSnapGeneFeaturePacket,
  patchSnapGeneSequenceAndFeatures,
  serializeGenbankRecords,
  type FeatureEditPatch,
  type SnapGeneFeatureSyncOp,
} from './documentSerializer'
import { GeneiousCircularView } from './GeneiousCircularView'
import { GeneiousLinearView } from './GeneiousLinearView'
import { getMessages, setUiLocale } from './i18n'
import { formatBpNumber, getRangeSpan, resolveDirection } from './mapGeometry'
import {
  formatFeatureDirection,
  getFeatureVisualStyle,
  type FeatureLike,
} from './palette'
import {
  assignStableFeatureIds,
  computeSelectionMetrics,
  extractSubsequence,
  formatQualifierEntries,
  getFeatureProteinSequence,
  isFullLengthSourceFeature,
  parseCoordinateInput,
  reverseComplement,
  type StableFeature,
} from './sequenceAnalysis'
import {
  adjustRangeForOp,
  applySequenceEdit,
  parseAndValidateDnaInput,
  type SequenceEditOp,
} from './sequenceEditor'

type SequenceDataRecord = {
  name?: string
  sequence: string
  size?: number
  circular?: boolean
  features?: FeatureLike[] | Record<string, FeatureLike>
  primers?: FeatureLike[] | Record<string, FeatureLike>
  [key: string]: unknown
}

type ParsedRecord = {
  success: boolean
  messages?: string[]
  parsedSequence?: SequenceDataRecord
}

type LayerState = {
  cutsites: boolean
  translations: boolean
  orfs: boolean
  primers: boolean
}

const viewer = document.querySelector<HTMLElement>('#viewer')!
const headerBar = document.querySelector<HTMLElement>('#viewer-header')!
const seqNameEl = document.querySelector<HTMLElement>('#seq-name')!
const seqTopologyEl = document.querySelector<HTMLElement>('#seq-topology')!
const seqMetaEl = document.querySelector<HTMLElement>('#seq-meta')!
const recordBar = document.querySelector<HTMLElement>('#records')!
const recordLabelEl = document.querySelector<HTMLLabelElement>('#record-label')!
const recordSelect = document.querySelector<HTMLSelectElement>('#record')!
const selectionMetricsEl = document.querySelector<HTMLElement>('#selection-metrics')!
const gotoForm = document.querySelector<HTMLFormElement>('#goto-form')!
const gotoInput = document.querySelector<HTMLInputElement>('#goto-input')!
const editActions = document.querySelector<HTMLElement>('#edit-actions')!
const undoBtn = document.querySelector<HTMLButtonElement>('#undo-btn')!
const redoBtn = document.querySelector<HTMLButtonElement>('#redo-btn')!
const editSeqBtn = document.querySelector<HTMLButtonElement>('#edit-seq-btn')!
const layersBtn = document.querySelector<HTMLButtonElement>('#layers-btn')!
const layersPopover = document.querySelector<HTMLElement>('#layers-popover')!
const featuresBtn = document.querySelector<HTMLButtonElement>('#features-btn')!
const featuresBtnLabel = document.querySelector<HTMLElement>('#features-btn-label')!
const featuresHiddenBadge = document.querySelector<HTMLElement>('#features-hidden-badge')!
const featuresPopover = document.querySelector<HTMLElement>('#features-popover')!
const featureModalBackdrop = document.querySelector<HTMLElement>('#feature-modal-backdrop')!
const featureModal = document.querySelector<HTMLElement>('#feature-modal')!
const toastEl = document.querySelector<HTMLElement>('#toast')!
const status = document.querySelector<HTMLElement>('#status')!

interface HistorySnapshot {
  content: EditorContent
  recordIndex: number
  recordData: SequenceDataRecord
  features: StableFeature[]
  selection: { start: number; end: number }
  caret: number
}

const MAX_HISTORY = 50

let editor: ReturnType<typeof createVectorEditor> | undefined
let docSession: EditorSession<EditorContent> | undefined
let currentContent: EditorContent | undefined
let records: ParsedRecord[] = []
let activeRecordIndex = 0
let warnings: string[] = []
let documentRevision = 0

let activeRecordData: SequenceDataRecord | undefined
let allFeatures: StableFeature[] = []
const hiddenFeatureIds = new Set<string>()
const hiddenFeatureTypes = new Set<string>()
let hideFullLengthSource = true
let featureSearchQuery = ''
let activeTypeFilter: string | null = null
let currentSelection: { start: number; end: number } = { start: -1, end: -1 }
let currentCaret = -1
let inspectedFeatureId: string | null = null
let editingFeatureId: string | null = null
let isSequenceEditorOpen = false
let undoStack: HistorySnapshot[] = []
let redoStack: HistorySnapshot[] = []
let toastTimer: number | undefined

const layerVisibility: LayerState = {
  cutsites: false,
  translations: false,
  orfs: false,
  primers: true,
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function applyStaticTranslations() {
  const m = getMessages()
  recordLabelEl.textContent = m.recordLabel
  viewer.setAttribute('aria-label', m.viewerAriaLabel)
  gotoInput.placeholder = m.gotoPlaceholder
  gotoInput.title = m.gotoTitle
  gotoInput.setAttribute('aria-label', m.gotoAria)
  undoBtn.title = m.undoTitle
  undoBtn.setAttribute('aria-label', m.undoTitle)
  redoBtn.title = m.redoTitle
  redoBtn.setAttribute('aria-label', m.redoTitle)
  editSeqBtn.textContent = m.editSeqBtn
  editSeqBtn.title = m.editSeqTitle
  layersBtn.textContent = m.layersBtn
  layersBtn.title = m.layersTitle
  featuresBtnLabel.textContent = m.featuresBtn
  if (!documentRevision && !status.hidden) {
    status.textContent = m.loadingSequenceDocument
  }
}

function canEditDocument(): boolean {
  return Boolean(docSession && !docSession.readOnly && activeRecordData && currentContent)
}

function updateEditControls() {
  const showEdit = Boolean(activeRecordData && docSession && !docSession.readOnly)
  editActions.hidden = !showEdit
  undoBtn.disabled = !showEdit || undoStack.length === 0
  redoBtn.disabled = !showEdit || redoStack.length === 0
}

function showToast(message: string, variant: 'info' | 'warn' = 'info') {
  if (!message) return
  if (toastTimer !== undefined) {
    window.clearTimeout(toastTimer)
  }
  toastEl.textContent = message
  toastEl.classList.toggle('is-warn', variant === 'warn')
  toastEl.hidden = false
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true
    toastTimer = undefined
  }, 1800)
}

function enforceLightTheme() {
  document.body.classList.remove('bp3-dark')
  document.documentElement.classList.remove('dark')
  document.documentElement.classList.add('light')
  document.documentElement.style.colorScheme = 'light'
}

function setStatus(message: string) {
  status.textContent = message
  status.hidden = !message
}

function getRecordSeqLen(seqData: SequenceDataRecord | undefined): number {
  if (!seqData?.sequence) return 0
  return seqData.size || seqData.sequence.length
}

function isFeatureHidden(feature: StableFeature): boolean {
  if (!activeRecordData) return false
  const seqLen = getRecordSeqLen(activeRecordData)
  const circular = Boolean(activeRecordData.circular)
  if (hideFullLengthSource && isFullLengthSourceFeature(feature, seqLen, circular)) {
    return true
  }
  if (hiddenFeatureIds.has(feature.id)) return true
  if (feature.type && hiddenFeatureTypes.has(feature.type)) return true
  return false
}

function getVisibleFeatures(): StableFeature[] {
  return allFeatures.filter((feature) => !isFeatureHidden(feature))
}

function getHiddenCount(): number {
  return allFeatures.length - getVisibleFeatures().length
}

function updateHeaderMetadata(sequenceData: SequenceDataRecord | undefined) {
  if (!sequenceData?.sequence) {
    headerBar.hidden = true
    return
  }
  const m = getMessages()
  const len = getRecordSeqLen(sequenceData)
  const visibleCount = getVisibleFeatures().length
  const totalCount = allFeatures.length
  const hiddenCount = totalCount - visibleCount

  seqNameEl.textContent = sequenceData.name || m.untitledSequence
  seqTopologyEl.textContent = sequenceData.circular ? m.topologyCircular : m.topologyLinear
  seqMetaEl.textContent = m.headerMetaVisible(formatBpNumber(len), visibleCount, totalCount)

  if (hiddenCount > 0) {
    featuresHiddenBadge.textContent = m.featuresHiddenBadge(hiddenCount)
    featuresHiddenBadge.hidden = false
  } else {
    featuresHiddenBadge.hidden = true
  }
  updateEditControls()
  headerBar.hidden = false
}

function updateSelectionAndCaretState(
  selectionLayer?: { start: number; end: number },
  caretPosition?: number,
) {
  if (selectionLayer && selectionLayer.start >= 0 && selectionLayer.end >= 0) {
    currentSelection = { start: selectionLayer.start, end: selectionLayer.end }
    currentCaret = -1
  } else {
    currentSelection = { start: -1, end: -1 }
    if (typeof caretPosition === 'number') {
      currentCaret = caretPosition
    }
  }
  updateSelectionMetrics(selectionLayer)
}

function updateSelectionMetrics(selectionLayer: { start: number; end: number } | undefined) {
  const start = selectionLayer?.start ?? -1
  const end = selectionLayer?.end ?? -1
  currentSelection = { start, end }

  if (!activeRecordData?.sequence || start < 0 || end < 0) {
    selectionMetricsEl.hidden = true
    selectionMetricsEl.textContent = ''
    return
  }

  const metrics = computeSelectionMetrics(
    activeRecordData.sequence,
    start,
    end,
    Boolean(activeRecordData.circular),
  )
  if (!metrics) {
    selectionMetricsEl.hidden = true
    selectionMetricsEl.textContent = ''
    return
  }

  const m = getMessages()
  const summary = m.selectionMetricsSummary(
    formatBpNumber(start + 1),
    formatBpNumber(end + 1),
    formatBpNumber(metrics.length),
    metrics.gcPercent,
    metrics.tmCelsius,
  )
  selectionMetricsEl.textContent = summary
  selectionMetricsEl.title = summary
  selectionMetricsEl.hidden = false
}

function syncVisibleFeatures(options?: {
  clearSelection?: boolean
  selectionLayer?: { start: number; end: number }
  caretPosition?: number
}) {
  const visibleFeatures = getVisibleFeatures()
  updateHeaderMetadata(activeRecordData)

  if (editor && activeRecordData) {
    const patch: Record<string, unknown> = {
      sequenceData: {
        ...activeRecordData,
        features: visibleFeatures,
      },
    }
    if (options?.clearSelection) {
      patch.selectionLayer = { start: -1, end: -1 }
      patch.caretPosition = -1
      updateSelectionAndCaretState({ start: -1, end: -1 }, -1)
    } else if (options?.selectionLayer !== undefined || options?.caretPosition !== undefined) {
      if (options.selectionLayer !== undefined) patch.selectionLayer = options.selectionLayer
      if (options.caretPosition !== undefined) patch.caretPosition = options.caretPosition
    }
    editor.updateEditor(patch)
  }

  if (!featuresPopover.hidden) {
    renderFeaturesPopover()
  }
  if (inspectedFeatureId) {
    const inspected = allFeatures.find((f) => f.id === inspectedFeatureId)
    if (inspected) renderFeatureInspector(inspected)
  }
}

function syncLayerVisibility() {
  if (!editor) return
  editor.updateEditor({
    annotationVisibility: {
      features: true,
      sequence: true,
      cutsites: layerVisibility.cutsites,
      cutsitesInSequence: layerVisibility.cutsites,
      orfs: layerVisibility.orfs,
      translations: layerVisibility.translations,
      cdsFeatureTranslations: layerVisibility.translations,
      primers: layerVisibility.primers,
    },
  })
}

function hideSingleFeature(feature: StableFeature) {
  hiddenFeatureIds.add(feature.id)
  const matchesSelection =
    currentSelection.start === feature.start && currentSelection.end === feature.end
  syncVisibleFeatures({ clearSelection: matchesSelection })
}

function hideFeatureType(typeName: string) {
  hiddenFeatureTypes.add(typeName)
  syncVisibleFeatures({ clearSelection: true })
}

function toggleSingleFeatureVisibility(feature: StableFeature) {
  if (isFeatureHidden(feature)) {
    if (
      activeRecordData &&
      hideFullLengthSource &&
      isFullLengthSourceFeature(
        feature,
        getRecordSeqLen(activeRecordData),
        Boolean(activeRecordData.circular),
      )
    ) {
      hideFullLengthSource = false
    }
    if (feature.type && hiddenFeatureTypes.has(feature.type)) {
      hiddenFeatureTypes.delete(feature.type)
    }
    hiddenFeatureIds.delete(feature.id)
    syncVisibleFeatures()
  } else {
    hideSingleFeature(feature)
  }
}

function showAllFeatures() {
  hiddenFeatureIds.clear()
  hiddenFeatureTypes.clear()
  hideFullLengthSource = false
  syncVisibleFeatures()
}

function findCanonicalFeature(annotation: FeatureLike | undefined): StableFeature | undefined {
  if (!annotation) return undefined
  if (annotation.id != null) {
    const byId = allFeatures.find((f) => f.id === String(annotation.id))
    if (byId) return byId
  }
  return allFeatures.find(
    (f) =>
      f.start === annotation.start &&
      f.end === annotation.end &&
      (f.name || '') === (annotation.name || '') &&
      (f.type || '') === (annotation.type || ''),
  )
}

const OVE_SKIP_MENU_CMDS = new Set([
  'viewFeatureProperties',
  'editFeature',
  'deleteFeature',
  'rotateToCaretPosition',
  'createMenuHolder',
  'reverseComplementSelection',
  'complementSelection',
  'changeCaseCmd',
])

const OVE_SKIP_MENU_TEXTS = new Set(['Create', 'Change Case'])

function cleanMenuSeparators(items: unknown[]): unknown[] {
  const out: unknown[] = []
  for (const item of items) {
    if (typeof item === 'string' && OVE_SKIP_MENU_CMDS.has(item)) continue
    if (
      item &&
      typeof item === 'object' &&
      'text' in item &&
      typeof (item as { text?: unknown }).text === 'string' &&
      OVE_SKIP_MENU_TEXTS.has((item as { text: string }).text)
    ) {
      continue
    }
    if (item === '--' && (out.length === 0 || out[out.length - 1] === '--')) continue
    out.push(item)
  }
  while (out[out.length - 1] === '--') out.pop()
  return out
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to execCommand when clipboard API is blocked in isolated frames.
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

function closePopovers() {
  layersPopover.hidden = true
  layersBtn.setAttribute('aria-expanded', 'false')
  layersBtn.classList.remove('is-open')
  featuresPopover.hidden = true
  featuresBtn.setAttribute('aria-expanded', 'false')
  featuresBtn.classList.remove('is-open')
}

function renderLayersPopover() {
  const m = getMessages()
  const items: Array<{ key: keyof LayerState; label: string }> = [
    { key: 'cutsites', label: m.layerCutsites },
    { key: 'translations', label: m.layerTranslations },
    { key: 'orfs', label: m.layerOrfs },
    { key: 'primers', label: m.layerPrimers },
  ]

  layersPopover.replaceChildren()
  const title = el('div', 'popover-title', m.layersTitle)
  layersPopover.append(title)

  const list = el('div', 'layer-list')
  for (const item of items) {
    const row = el('label', 'layer-option')
    const checkbox = el('input')
    checkbox.type = 'checkbox'
    checkbox.checked = layerVisibility[item.key]
    checkbox.addEventListener('change', () => {
      layerVisibility[item.key] = checkbox.checked
      syncLayerVisibility()
    })
    const text = el('span', undefined, item.label)
    row.append(checkbox, text)
    list.append(row)
  }
  layersPopover.append(list)
}

function renderFeaturesPopover() {
  const m = getMessages()
  const seqLen = getRecordSeqLen(activeRecordData)
  const circular = Boolean(activeRecordData?.circular)
  const hasFullLengthSource = allFeatures.some((f) =>
    isFullLengthSourceFeature(f, seqLen, circular),
  )

  const prevScrollTop =
    featuresPopover.querySelector<HTMLElement>('.feat-list')?.scrollTop ?? 0
  const searchFocused = document.activeElement?.classList.contains('feat-search-input') ?? false

  featuresPopover.replaceChildren()

  const head = el('div', 'feat-popover-head')
  const search = el('input', 'feat-search-input')
  search.type = 'search'
  search.placeholder = m.featuresSearchPlaceholder
  search.value = featureSearchQuery
  search.addEventListener('input', () => {
    featureSearchQuery = search.value
    renderFeaturesPopover()
  })
  head.append(search)

  if (getHiddenCount() > 0) {
    const showAllBtn = el('button', 'feat-show-all-btn', m.showAllFeatures)
    showAllBtn.type = 'button'
    showAllBtn.addEventListener('click', () => showAllFeatures())
    head.append(showAllBtn)
  }
  featuresPopover.append(head)

  if (hasFullLengthSource) {
    const srcRow = el('label', 'feat-source-toggle')
    const cb = el('input')
    cb.type = 'checkbox'
    cb.checked = hideFullLengthSource
    cb.addEventListener('change', () => {
      hideFullLengthSource = cb.checked
      syncVisibleFeatures({ clearSelection: cb.checked })
    })
    srcRow.append(cb, el('span', undefined, m.hideFullLengthSource))
    featuresPopover.append(srcRow)
  }

  const distinctTypes = [...new Set(allFeatures.map((f) => f.type).filter(Boolean) as string[])]
  if (distinctTypes.length > 1) {
    const chips = el('div', 'feat-type-chips')
    const allChip = el(
      'button',
      `feat-type-chip ${activeTypeFilter === null ? 'is-active' : ''}`,
      m.featureTypeAll,
    )
    allChip.type = 'button'
    allChip.addEventListener('click', () => {
      activeTypeFilter = null
      renderFeaturesPopover()
    })
    chips.append(allChip)

    for (const typeName of distinctTypes) {
      const hiddenType = hiddenFeatureTypes.has(typeName)
      const chip = el(
        'button',
        `feat-type-chip ${activeTypeFilter === typeName ? 'is-active' : ''} ${hiddenType ? 'is-hidden-type' : ''}`,
        typeName,
      )
      chip.type = 'button'
      chip.addEventListener('click', () => {
        activeTypeFilter = activeTypeFilter === typeName ? null : typeName
        renderFeaturesPopover()
      })
      chips.append(chip)
    }
    featuresPopover.append(chips)
  }

  const query = featureSearchQuery.trim().toLowerCase()
  const filtered = allFeatures.filter((feature) => {
    if (activeTypeFilter && feature.type !== activeTypeFilter) return false
    if (!query) return true
    const nameMatch = (feature.name || '').toLowerCase().includes(query)
    const typeMatch = (feature.type || '').toLowerCase().includes(query)
    if (nameMatch || typeMatch) return true
    return formatQualifierEntries(feature.notes).some(
      (entry) =>
        entry.key.toLowerCase().includes(query) ||
        entry.values.some((v) => v.toLowerCase().includes(query)),
    )
  })

  const list = el('div', 'feat-list')
  if (!filtered.length) {
    list.append(el('div', 'feat-empty', m.noMatchingFeatures))
  } else {
    for (const feature of filtered) {
      const hidden = isFeatureHidden(feature)
      const style = getFeatureVisualStyle(feature)
      const row = el('div', `feat-row ${hidden ? 'is-hidden' : ''}`)

      const eyeBtn = el('button', 'feat-eye-btn', hidden ? '○' : '●')
      eyeBtn.type = 'button'
      eyeBtn.title = hidden ? m.featureShowAction : m.featureHideAction
      eyeBtn.setAttribute('aria-label', eyeBtn.title)
      eyeBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        toggleSingleFeatureVisibility(feature)
      })

      const mainBtn = el('button', 'feat-main-btn')
      mainBtn.type = 'button'

      const swatch = el('span', 'feat-swatch')
      swatch.style.backgroundColor = style.fill
      swatch.style.borderColor = style.stroke

      const textCol = el('span', 'feat-text-col')
      const topLine = el('span', 'feat-top-line')
      topLine.append(el('span', 'feat-name', feature.name || feature.type || m.untitledSequence))
      if (feature.type) {
        topLine.append(el('span', 'feat-type', feature.type))
      }

      const span = getRangeSpan(feature.start, feature.end, seqLen, circular)
      const metaText = `${formatBpNumber(feature.start + 1)}..${formatBpNumber(feature.end + 1)} · ${formatBpNumber(span)} bp · ${formatFeatureDirection(feature)}`
      const subLine = el('span', 'feat-sub-line', metaText)
      textCol.append(topLine, subLine)

      mainBtn.append(swatch, textCol)
      mainBtn.addEventListener('click', () => {
        if (hidden) {
          toggleSingleFeatureVisibility(feature)
        }
        const selection = { start: feature.start, end: feature.end }
        editor?.updateEditor({ selectionLayer: selection, caretPosition: -1 })
        updateSelectionAndCaretState(selection, -1)
      })
      mainBtn.addEventListener('dblclick', (e) => {
        e.preventDefault()
        e.stopPropagation()
        closePopovers()
        openFeatureEditor(feature)
      })

      const infoBtn = el('button', 'feat-info-btn', 'i')
      infoBtn.type = 'button'
      infoBtn.title = m.featureInspectAction
      infoBtn.setAttribute('aria-label', m.featureInspectAction)
      infoBtn.addEventListener('click', (e) => {
        e.stopPropagation()
        closePopovers()
        openFeatureInspector(feature)
      })

      row.append(eyeBtn, mainBtn, infoBtn)
      list.append(row)
    }
  }
  featuresPopover.append(list)
  list.scrollTop = prevScrollTop

  if (searchFocused) {
    search.focus()
    search.setSelectionRange(search.value.length, search.value.length)
  }
}

function closeFeatureModal() {
  inspectedFeatureId = null
  editingFeatureId = null
  isSequenceEditorOpen = false
  featureModalBackdrop.hidden = true
  featureModal.replaceChildren()
}

function captureSnapshot(): HistorySnapshot | null {
  if (!currentContent || !activeRecordData) return null
  return {
    content: currentContent,
    recordIndex: activeRecordIndex,
    recordData: { ...activeRecordData },
    features: [...allFeatures],
    selection: { ...currentSelection },
    caret: currentCaret,
  }
}

function pushUndoSnapshot() {
  const snap = captureSnapshot()
  if (!snap) return
  undoStack.push(snap)
  if (undoStack.length > MAX_HISTORY) {
    undoStack.shift()
  }
  redoStack = []
  updateEditControls()
}

function applyRestoredSnapshot(snap: HistorySnapshot) {
  currentContent = snap.content
  activeRecordIndex = snap.recordIndex
  allFeatures = [...snap.features]
  activeRecordData = {
    ...snap.recordData,
    features: allFeatures,
  }
  if (records[activeRecordIndex]?.parsedSequence) {
    records[activeRecordIndex] = {
      ...records[activeRecordIndex],
      parsedSequence: activeRecordData,
    }
  }
  docSession?.change(snap.content)
  closeFeatureModal()
  updateSelectionAndCaretState(snap.selection, snap.caret)
  syncVisibleFeatures({
    selectionLayer: snap.selection,
    caretPosition: snap.caret,
  })
  updateEditControls()
}

function performUndo() {
  if (!canEditDocument() || undoStack.length === 0) return
  const prev = undoStack.pop()!
  const curr = captureSnapshot()
  if (curr) {
    redoStack.push(curr)
  }
  applyRestoredSnapshot(prev)
  showToast(getMessages().toastUndone)
}

function performRedo() {
  if (!canEditDocument() || redoStack.length === 0) return
  const next = redoStack.pop()!
  const curr = captureSnapshot()
  if (curr) {
    undoStack.push(curr)
  }
  applyRestoredSnapshot(next)
  showToast(getMessages().toastRedone)
}

interface CommitSequenceEditOptions {
  selectResult?: boolean
  toastText?: string
  featureMetaPatch?: {
    featureId: string
    patch: Omit<FeatureEditPatch, 'start' | 'end'>
  }
}

function commitSequenceEdit(
  op: SequenceEditOp,
  options?: CommitSequenceEditOptions,
): boolean {
  if (!canEditDocument() || !activeRecordData || !currentContent) return false
  const m = getMessages()
  const oldSeqLen = activeRecordData.sequence.length
  const circular = Boolean(activeRecordData.circular)

  let editResult
  try {
    editResult = applySequenceEdit(
      {
        sequence: activeRecordData.sequence,
        circular,
        features: allFeatures,
        primers: activeRecordData.primers,
      },
      op,
    )
  } catch (err) {
    const code = err instanceof Error ? err.message : ''
    if (code === 'EMPTY_SEQUENCE') {
      showToast(m.toastCannotDeleteAll, 'warn')
    } else {
      showToast(m.saveFailedNotice, 'warn')
    }
    return false
  }

  let nextFeatures = editResult.features
  let appliedMetaPatch: FeatureEditPatch | undefined
  if (options?.featureMetaPatch) {
    const metaInfo = options.featureMetaPatch
    nextFeatures = editResult.features.map((f) => {
      if (f.id !== metaInfo.featureId) return f
      appliedMetaPatch = {
        ...metaInfo.patch,
        start: f.start,
        end: f.end,
      }
      const patched: StableFeature = {
        ...applyFeaturePatch(f, appliedMetaPatch),
        id: f.id,
      }
      if (patched.notes && 'translation' in patched.notes) {
        const cleanedNotes = { ...patched.notes }
        delete cleanedNotes.translation
        patched.notes = cleanedNotes
      }
      return patched
    })
  }

  const nextRecordData: SequenceDataRecord = {
    ...activeRecordData,
    sequence: editResult.sequence,
    size: editResult.size,
    features: nextFeatures,
    ...(editResult.primers ? { primers: editResult.primers } : {}),
  }

  let nextContent: EditorContent
  try {
    if (currentContent.kind === 'text') {
      const nextRecordsData = records
        .map((rec, idx) => (idx === activeRecordIndex ? nextRecordData : rec.parsedSequence))
        .filter((rec): rec is SequenceDataRecord => Boolean(rec))

      nextContent = {
        kind: 'text',
        text: serializeGenbankRecords(nextRecordsData, currentContent.text),
      }
    } else {
      const nextSeqLen = editResult.sequence.length
      const featureOps: SnapGeneFeatureSyncOp[] = editResult.syncRecords.map((sr) => {
        if (!sr.feature) return { deleted: true }
        const wrapNeedsLenRefresh =
          circular && sr.feature.start > sr.feature.end && nextSeqLen !== oldSeqLen
        const fWithLoc = sr.feature as StableFeature & {
          locations?: Array<{ start: number; end: number }>
        }
        const opOut: SnapGeneFeatureSyncOp = {
          ...(sr.clearTranslation ? { clearTranslation: true } : {}),
          ...(sr.directionFlipped ? { direction: resolveDirection(sr.feature) } : {}),
          ...(sr.coordsChanged || wrapNeedsLenRefresh
            ? {
                start: sr.feature.start,
                end: sr.feature.end,
                ...(fWithLoc.locations && fWithLoc.locations.length > 1
                  ? { locations: fWithLoc.locations }
                  : {}),
              }
            : {}),
        }
        if (
          options?.featureMetaPatch &&
          appliedMetaPatch &&
          sr.feature.id === options.featureMetaPatch.featureId
        ) {
          opOut.patch = appliedMetaPatch
        }
        return opOut
      })

      nextContent = {
        kind: 'bytes',
        bytes: patchSnapGeneSequenceAndFeatures(
          currentContent.bytes,
          editResult.sequence,
          featureOps,
          circular,
          (start0, end0) => adjustRangeForOp({ start: start0, end: end0 }, oldSeqLen, circular, op),
        ),
      }
    }
  } catch {
    showToast(m.saveFailedNotice, 'warn')
    return false
  }

  pushUndoSnapshot()
  allFeatures = nextFeatures
  activeRecordData = nextRecordData
  if (records[activeRecordIndex]?.parsedSequence) {
    records[activeRecordIndex] = {
      ...records[activeRecordIndex],
      parsedSequence: nextRecordData,
    }
  }
  currentContent = nextContent
  docSession?.change(nextContent)

  const useSelection = Boolean(options?.selectResult) && editResult.nextSelection.start >= 0
  const targetSel = useSelection ? editResult.nextSelection : { start: -1, end: -1 }
  const targetCaret = useSelection ? -1 : editResult.nextCaret

  updateSelectionAndCaretState(targetSel, targetCaret)
  syncVisibleFeatures({
    selectionLayer: targetSel,
    caretPosition: targetCaret,
  })
  updateEditControls()
  if (options?.toastText) {
    showToast(options.toastText)
  }
  return true
}

function renderFeatureInspector(feature: StableFeature) {
  const m = getMessages()
  const seqStr = activeRecordData?.sequence || ''
  const seqLen = getRecordSeqLen(activeRecordData)
  const circular = Boolean(activeRecordData?.circular)
  const style = getFeatureVisualStyle(feature)
  const hidden = isFeatureHidden(feature)
  const span = getRangeSpan(feature.start, feature.end, seqLen, circular)
  const dna = extractSubsequence(seqStr, feature.start, feature.end, circular)
  const metrics = computeSelectionMetrics(seqStr, feature.start, feature.end, circular)
  const protein = getFeatureProteinSequence(feature, seqStr, circular)
  const qualifiers = formatQualifierEntries(feature.notes)

  featureModal.replaceChildren()

  const modalHead = el('div', 'modal-head')
  const titleWrap = el('div', 'modal-title-wrap')
  const swatch = el('span', 'modal-swatch')
  swatch.style.backgroundColor = style.fill
  swatch.style.borderColor = style.stroke
  const titleEl = el(
    'h2',
    'modal-title',
    feature.name || feature.type || m.inspectorTitle,
  )
  titleEl.id = 'feature-modal-title'
  titleWrap.append(swatch, titleEl)
  if (feature.type) {
    titleWrap.append(el('span', 'modal-type-badge', feature.type))
  }

  const closeBtn = el('button', 'modal-close-btn', '×')
  closeBtn.type = 'button'
  closeBtn.title = m.closeLabel
  closeBtn.setAttribute('aria-label', m.closeLabel)
  closeBtn.addEventListener('click', () => closeFeatureModal())

  modalHead.append(titleWrap, closeBtn)
  featureModal.append(modalHead)

  const metricsGrid = el('div', 'modal-metrics-grid')
  const addMetric = (label: string, value: string) => {
    const card = el('div', 'modal-metric-card')
    card.append(el('span', 'modal-metric-label', label))
    card.append(el('span', 'modal-metric-value', value))
    metricsGrid.append(card)
  }
  addMetric(
    m.inspectorCoordinates,
    `${formatBpNumber(feature.start + 1)}..${formatBpNumber(feature.end + 1)}`,
  )
  addMetric(m.inspectorLength, `${formatBpNumber(span)} bp`)
  addMetric(m.inspectorDirection, formatFeatureDirection(feature))
  if (metrics) {
    addMetric(m.inspectorGc, `${metrics.gcPercent.toFixed(1)}%`)
    if (metrics.tmCelsius != null) {
      addMetric(m.inspectorTm, `${metrics.tmCelsius.toFixed(1)}°C`)
    }
  }
  featureModal.append(metricsGrid)

  const actions = el('div', 'modal-actions')
  const editBtn = el('button', 'modal-btn modal-btn-primary', m.editFeatureBtn)
  editBtn.type = 'button'
  editBtn.addEventListener('click', () => {
    openFeatureEditor(feature)
  })
  actions.append(editBtn)

  const bindCopyBtn = (label: string, textToCopy: string) => {
    const btn = el('button', 'modal-btn', label)
    btn.type = 'button'
    btn.addEventListener('click', () => {
      void copyText(textToCopy).then((ok) => {
        if (!ok) return
        btn.textContent = m.copiedFeedback
        btn.classList.add('is-copied')
        window.setTimeout(() => {
          btn.textContent = label
          btn.classList.remove('is-copied')
        }, 1400)
      })
    })
    actions.append(btn)
  }

  if (dna) {
    bindCopyBtn(m.copyDna, dna)
    bindCopyBtn(m.copyRevComp, reverseComplement(dna))
  }
  if (protein) {
    bindCopyBtn(m.copyProtein, protein.sequence)
  }

  const toggleVisBtn = el(
    'button',
    'modal-btn modal-btn-secondary',
    hidden ? m.featureShowAction : m.featureHideAction,
  )
  toggleVisBtn.type = 'button'
  toggleVisBtn.addEventListener('click', () => {
    toggleSingleFeatureVisibility(feature)
  })
  actions.append(toggleVisBtn)
  featureModal.append(actions)

  const body = el('div', 'modal-body')

  if (protein) {
    const protSection = el('section', 'modal-section')
    const secHead = el('div', 'modal-section-head')
    secHead.append(el('h3', 'modal-section-title', m.inspectorProteinSeq))
    secHead.append(
      el(
        'span',
        'modal-section-tag',
        `${protein.fromAnnotation ? m.inspectorProteinAnnotated : m.inspectorProteinComputed} · ${protein.sequence.length} aa`,
      ),
    )
    const seqBox = el('pre', 'modal-protein-box', protein.sequence)
    protSection.append(secHead, seqBox)
    body.append(protSection)
  }

  const qualSection = el('section', 'modal-section')
  qualSection.append(el('h3', 'modal-section-title', m.inspectorQualifiers))
  const displayQualifiers = qualifiers.filter((q) => q.key !== 'translation')
  if (!displayQualifiers.length) {
    qualSection.append(el('p', 'modal-empty-note', m.inspectorNoQualifiers))
  } else {
    const table = el('div', 'modal-qual-list')
    for (const q of displayQualifiers) {
      const row = el('div', 'modal-qual-row')
      row.append(el('span', 'modal-qual-key', `/${q.key}`))
      row.append(el('span', 'modal-qual-val', q.values.join('; ')))
      table.append(row)
    }
    qualSection.append(table)
  }
  body.append(qualSection)
  featureModal.append(body)
}

function openFeatureInspector(feature: StableFeature) {
  editingFeatureId = null
  isSequenceEditorOpen = false
  inspectedFeatureId = feature.id
  renderFeatureInspector(feature)
  featureModalBackdrop.hidden = false
}

function formatDnaMetaSummary(seq: string, invalidCount: number, deltaFromOrig?: number): string {
  const m = getMessages()
  if (invalidCount > 0) {
    return `${formatBpNumber(seq.length)} bp`
  }
  const lenText = `${formatBpNumber(seq.length)} bp`
  const metrics = seq.length > 0 ? computeSelectionMetrics(seq, 0, seq.length - 1, false) : null
  const gcText = metrics ? ` · GC ${metrics.gcPercent.toFixed(1)}%` : ''
  const deltaText =
    deltaFromOrig !== undefined ? ` · ${m.seqModifiedDelta(deltaFromOrig)}` : ''
  return `${lenText}${gcText}${deltaText}`
}

function openFeatureEditor(feature: StableFeature) {
  if (!activeRecordData || !currentContent) return
  closePopovers()
  inspectedFeatureId = null
  isSequenceEditorOpen = false
  editingFeatureId = feature.id

  const m = getMessages()
  const seqLen = getRecordSeqLen(activeRecordData)
  const circular = Boolean(activeRecordData.circular)
  const isReadOnly = !docSession || docSession.readOnly
  const style = getFeatureVisualStyle(feature)

  const initialDir = resolveDirection(feature)
  const initialNoteRaw = Array.isArray(feature.notes?.note)
    ? feature.notes.note.map((v) => String(v ?? '').trim()).filter(Boolean).join('\n')
    : feature.notes?.note != null
      ? String(feature.notes.note)
      : ''

  let loadedDna = extractSubsequence(activeRecordData.sequence, feature.start, feature.end, circular)
  let dnaDirty = false
  let colorTouched = Boolean(feature.color)
  let selectedColor = style.fill

  featureModal.replaceChildren()

  const modalHead = el('div', 'modal-head')
  const titleWrap = el('div', 'modal-title-wrap')
  const headSwatch = el('span', 'modal-swatch')
  headSwatch.style.backgroundColor = selectedColor
  headSwatch.style.borderColor = style.stroke
  const titleEl = el('h2', 'modal-title', m.editModalTitle)
  titleEl.id = 'feature-modal-title'
  titleWrap.append(headSwatch, titleEl)
  if (feature.type) {
    titleWrap.append(el('span', 'modal-type-badge', feature.type))
  }

  const closeBtn = el('button', 'modal-close-btn', '×')
  closeBtn.type = 'button'
  closeBtn.title = m.closeLabel
  closeBtn.setAttribute('aria-label', m.closeLabel)
  closeBtn.addEventListener('click', () => closeFeatureModal())
  modalHead.append(titleWrap, closeBtn)
  featureModal.append(modalHead)

  const form = el('form', 'edit-form')
  form.noValidate = true

  if (isReadOnly) {
    form.append(el('div', 'edit-readonly-banner', m.readOnlyEditNotice))
  }

  const makeField = (labelText: string, control: HTMLElement) => {
    const wrap = el('label', 'edit-field')
    wrap.append(el('span', 'edit-field-label', labelText), control)
    return wrap
  }

  const nameInput = el('input', 'edit-input')
  nameInput.type = 'text'
  nameInput.value = feature.name || ''
  nameInput.disabled = isReadOnly

  const typeDatalistId = 'feature-type-datalist'
  const typeInput = el('input', 'edit-input')
  typeInput.type = 'text'
  typeInput.setAttribute('list', typeDatalistId)
  typeInput.value = feature.type || 'misc_feature'
  typeInput.disabled = isReadOnly

  const typeDatalist = el('datalist')
  typeDatalist.id = typeDatalistId
  const typeChoices = [
    ...new Set([
      ...COMMON_FEATURE_TYPES,
      ...(allFeatures.map((f) => f.type).filter(Boolean) as string[]),
    ]),
  ]
  for (const t of typeChoices) {
    const opt = document.createElement('option')
    opt.value = t
    typeDatalist.append(opt)
  }

  const row1 = el('div', 'edit-grid-2')
  const typeFieldWrap = makeField(m.fieldType, typeInput)
  typeFieldWrap.append(typeDatalist)
  row1.append(makeField(m.fieldName, nameInput), typeFieldWrap)
  form.append(row1)

  const startInput = el('input', 'edit-input')
  startInput.type = 'number'
  startInput.min = '1'
  startInput.max = String(seqLen)
  startInput.step = '1'
  startInput.value = String(feature.start + 1)
  startInput.disabled = isReadOnly

  const endInput = el('input', 'edit-input')
  endInput.type = 'number'
  endInput.min = '1'
  endInput.max = String(seqLen)
  endInput.step = '1'
  endInput.value = String(feature.end + 1)
  endInput.disabled = isReadOnly

  const row2 = el('div', 'edit-grid-2')
  row2.append(makeField(m.fieldStart, startInput), makeField(m.fieldEnd, endInput))
  form.append(row2)

  const dirSelect = el('select', 'edit-select')
  dirSelect.append(
    new Option(m.directionForward, '1'),
    new Option(m.directionReverse, '-1'),
    new Option(m.directionNone, '0'),
  )
  dirSelect.value = String(initialDir)
  dirSelect.disabled = isReadOnly
  form.append(makeField(m.fieldDirection, dirSelect))

  const colorRow = el('div', 'edit-color-row')
  const colorInput = el('input', 'edit-color-picker')
  colorInput.type = 'color'
  colorInput.value = /^#[0-9a-fA-F]{6}$/.test(selectedColor) ? selectedColor : '#38bdf8'
  colorInput.disabled = isReadOnly

  const colorHexLabel = el('span', 'edit-color-hex', colorInput.value.toLowerCase())
  const swatchButtons: HTMLButtonElement[] = []

  const syncSelectedColor = (nextHex: string) => {
    selectedColor = nextHex.toLowerCase()
    colorTouched = true
    colorInput.value = selectedColor
    colorHexLabel.textContent = selectedColor
    headSwatch.style.backgroundColor = selectedColor
    for (const btn of swatchButtons) {
      btn.classList.toggle('is-active', btn.dataset.color === selectedColor)
    }
  }

  colorInput.addEventListener('input', () => syncSelectedColor(colorInput.value))

  const swatchesWrap = el('div', 'edit-color-swatches')
  for (const preset of FEATURE_COLOR_PRESETS) {
    const sw = el('button', 'edit-color-swatch')
    sw.type = 'button'
    sw.dataset.color = preset.toLowerCase()
    sw.style.backgroundColor = preset
    sw.title = preset
    sw.setAttribute('aria-label', preset)
    sw.disabled = isReadOnly
    if (preset.toLowerCase() === colorInput.value.toLowerCase()) {
      sw.classList.add('is-active')
    }
    sw.addEventListener('click', () => syncSelectedColor(preset))
    swatchButtons.push(sw)
    swatchesWrap.append(sw)
  }
  colorRow.append(colorInput, colorHexLabel, swatchesWrap)
  const colorField = el('div', 'edit-field')
  colorField.append(el('span', 'edit-field-label', m.fieldColor), colorRow)
  form.append(colorField)

  const dnaField = el('div', 'edit-field')
  const dnaHead = el('div', 'edit-seq-head')
  dnaHead.append(el('span', 'edit-field-label', m.fieldSequenceTopStrand))
  const dnaHeadRight = el('div', 'edit-seq-actions')
  const dnaMetaSpan = el('span', 'edit-seq-meta')
  const revCompMiniBtn = el('button', 'edit-mini-btn', m.btnRevComp)
  revCompMiniBtn.type = 'button'
  revCompMiniBtn.disabled = isReadOnly
  dnaHeadRight.append(dnaMetaSpan, revCompMiniBtn)
  dnaHead.append(dnaHeadRight)

  const dnaInput = el('textarea', 'edit-textarea edit-seq-textarea')
  dnaInput.rows = 3
  dnaInput.spellcheck = false
  dnaInput.placeholder = m.dnaInputPlaceholder
  dnaInput.value = loadedDna
  dnaInput.disabled = isReadOnly

  const dnaAutoHint = el('div', 'edit-seq-hint')
  dnaAutoHint.hidden = true
  dnaField.append(dnaHead, dnaInput, dnaAutoHint)
  form.append(dnaField)

  const refreshDnaStatus = () => {
    const parsed = parseAndValidateDnaInput(dnaInput.value)
    const modified =
      parsed.invalidChars.length > 0 ||
      parsed.sequence.toUpperCase() !== loadedDna.toUpperCase()
    dnaDirty = modified
    const delta = parsed.sequence.length - loadedDna.length
    dnaMetaSpan.textContent = formatDnaMetaSummary(
      parsed.sequence,
      parsed.invalidChars.length,
      modified ? delta : undefined,
    )

    const s1 = Number(startInput.value)
    const e1 = Number(endInput.value)
    const validCoords =
      Number.isInteger(s1) &&
      Number.isInteger(e1) &&
      s1 >= 1 &&
      e1 >= 1 &&
      s1 <= seqLen &&
      e1 <= seqLen &&
      (circular || s1 <= e1)
    if (
      modified &&
      parsed.invalidChars.length === 0 &&
      parsed.sequence.length > 0 &&
      validCoords
    ) {
      const oldSpan = getRangeSpan(s1 - 1, e1 - 1, seqLen, circular)
      const newLen = parsed.sequence.length
      if (newLen !== oldSpan) {
        const wrapping = circular && s1 > e1
        const nextLen = seqLen - oldSpan + newLen
        const pStart1 = wrapping ? 1 : s1
        const pEnd1 = wrapping ? newLen : ((s1 - 1 + newLen - 1) % nextLen) + 1
        dnaAutoHint.textContent = m.seqAutoEndHint(formatBpNumber(pStart1), formatBpNumber(pEnd1))
        dnaAutoHint.hidden = false
        return
      }
    }
    dnaAutoHint.hidden = true
  }

  refreshDnaStatus()

  const reloadDnaFromCoordsIfClean = () => {
    if (!dnaDirty && activeRecordData) {
      const s1 = Number(startInput.value)
      const e1 = Number(endInput.value)
      if (
        Number.isInteger(s1) &&
        Number.isInteger(e1) &&
        s1 >= 1 &&
        e1 >= 1 &&
        s1 <= seqLen &&
        e1 <= seqLen &&
        (circular || s1 <= e1)
      ) {
        loadedDna = extractSubsequence(activeRecordData.sequence, s1 - 1, e1 - 1, circular)
        dnaInput.value = loadedDna
      }
    }
    refreshDnaStatus()
  }

  startInput.addEventListener('input', reloadDnaFromCoordsIfClean)
  endInput.addEventListener('input', reloadDnaFromCoordsIfClean)
  dnaInput.addEventListener('input', refreshDnaStatus)

  const noteInput = el('textarea', 'edit-textarea')
  noteInput.rows = 2
  noteInput.placeholder = m.fieldNotePlaceholder
  noteInput.value = initialNoteRaw
  noteInput.disabled = isReadOnly
  form.append(makeField(m.fieldNote, noteInput))

  const errorBox = el('div', 'edit-error')
  errorBox.hidden = true
  form.append(errorBox)

  const showError = (msg: string) => {
    errorBox.textContent = msg
    errorBox.hidden = false
  }

  revCompMiniBtn.addEventListener('click', () => {
    if (isReadOnly) return
    errorBox.hidden = true
    const parsed = parseAndValidateDnaInput(dnaInput.value)
    if (parsed.invalidChars.length > 0) {
      showError(m.errInvalidDnaChars(parsed.invalidChars.join(' ')))
      dnaInput.focus()
      return
    }
    dnaInput.value = reverseComplement(parsed.sequence)
    refreshDnaStatus()
  })

  const footer = el('div', 'edit-footer')
  const cancelBtn = el('button', 'modal-btn', m.cancelBtn)
  cancelBtn.type = 'button'
  cancelBtn.addEventListener('click', () => closeFeatureModal())

  const saveBtn = el('button', 'modal-btn modal-btn-primary', m.saveBtn)
  saveBtn.type = 'submit'
  saveBtn.disabled = isReadOnly

  footer.append(cancelBtn, saveBtn)
  form.append(footer)

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (isReadOnly || !activeRecordData || !currentContent) return
    errorBox.hidden = true

    const nextName = nameInput.value.trim()
    if (!nextName) {
      showError(m.errNameRequired)
      nameInput.focus()
      return
    }
    const nextType = typeInput.value.trim()
    if (!nextType) {
      showError(m.errTypeRequired)
      typeInput.focus()
      return
    }
    const start1 = Number(startInput.value)
    const end1 = Number(endInput.value)
    if (
      !Number.isInteger(start1) ||
      !Number.isInteger(end1) ||
      start1 < 1 ||
      end1 < 1 ||
      start1 > seqLen ||
      end1 > seqLen ||
      (!circular && start1 > end1)
    ) {
      showError(m.errRangeInvalid(formatBpNumber(seqLen), circular))
      startInput.focus()
      return
    }

    const parsedDna = parseAndValidateDnaInput(dnaInput.value)
    if (parsedDna.invalidChars.length > 0) {
      showError(m.errInvalidDnaChars(parsedDna.invalidChars.join(' ')))
      dnaInput.focus()
      return
    }
    if (!parsedDna.sequence.length) {
      showError(m.errEmptyInsert)
      dnaInput.focus()
      return
    }

    const dirVal = Number(dirSelect.value)
    const direction: 1 | -1 | 0 = dirVal === -1 ? -1 : dirVal === 0 ? 0 : 1
    const baseSlice = extractSubsequence(activeRecordData.sequence, start1 - 1, end1 - 1, circular)
    const dnaChanged = parsedDna.sequence.toUpperCase() !== baseSlice.toUpperCase()

    if (dnaChanged) {
      const ok = commitSequenceEdit(
        {
          kind: 'replace',
          start: start1 - 1,
          end: end1 - 1,
          sequence: parsedDna.sequence,
          preserveFeatureId: feature.id,
        },
        {
          selectResult: true,
          toastText: m.toastFeatureSaved,
          featureMetaPatch: {
            featureId: feature.id,
            patch: {
              name: nextName,
              type: nextType,
              direction,
              ...(colorTouched ? { color: selectedColor } : {}),
              ...(noteInput.value.trim() !== initialNoteRaw.trim() ? { note: noteInput.value } : {}),
            },
          },
        },
      )
      if (!ok) {
        showError(m.saveFailedNotice)
        return
      }
      closeFeatureModal()
      return
    }

    const patch: FeatureEditPatch = {
      name: nextName,
      type: nextType,
      start: start1 - 1,
      end: end1 - 1,
      direction,
      ...(colorTouched ? { color: selectedColor } : {}),
      ...(noteInput.value.trim() !== initialNoteRaw.trim() ? { note: noteInput.value } : {}),
    }

    const featureIndex = allFeatures.findIndex((f) => f.id === feature.id)
    if (featureIndex < 0) {
      showError(m.saveFailedNotice)
      return
    }

    const updatedFeature: StableFeature = {
      ...applyFeaturePatch(feature, patch),
      id: feature.id,
    }
    const nextFeatures = allFeatures.map((f, idx) => (idx === featureIndex ? updatedFeature : f))

    let nextContent: EditorContent
    try {
      if (currentContent.kind === 'text') {
        const nextRecordsData = records
          .map((rec, idx) => {
            if (!rec.parsedSequence) return null
            return idx === activeRecordIndex
              ? { ...rec.parsedSequence, features: nextFeatures }
              : rec.parsedSequence
          })
          .filter((rec): rec is SequenceDataRecord => Boolean(rec))

        nextContent = {
          kind: 'text',
          text: serializeGenbankRecords(nextRecordsData, currentContent.text),
        }
      } else {
        nextContent = {
          kind: 'bytes',
          bytes: patchSnapGeneFeaturePacket(
            currentContent.bytes,
            featureIndex,
            patch,
            seqLen,
            circular,
          ),
        }
      }
    } catch {
      showError(m.saveFailedNotice)
      return
    }

    pushUndoSnapshot()
    allFeatures = nextFeatures
    activeRecordData = {
      ...activeRecordData,
      features: nextFeatures,
    }
    if (records[activeRecordIndex]?.parsedSequence) {
      records[activeRecordIndex] = {
        ...records[activeRecordIndex],
        parsedSequence: activeRecordData,
      }
    }
    currentContent = nextContent
    docSession?.change(nextContent)

    closeFeatureModal()
    const selection = { start: updatedFeature.start, end: updatedFeature.end }
    updateSelectionAndCaretState(selection, -1)
    syncVisibleFeatures({ selectionLayer: selection, caretPosition: -1 })
    updateEditControls()
    showToast(m.toastFeatureSaved)
  })

  featureModal.append(form)
  featureModalBackdrop.hidden = false
  if (!isReadOnly) {
    nameInput.focus()
    nameInput.select()
  }
}

interface SequenceEditorInit {
  mode?: 'replace' | 'insert'
  start?: number
  end?: number
  position?: number
}

function openSequenceEditor(initial?: SequenceEditorInit) {
  if (!activeRecordData || !currentContent) return
  closePopovers()
  inspectedFeatureId = null
  editingFeatureId = null
  isSequenceEditorOpen = true

  const m = getMessages()
  const seqStr = activeRecordData.sequence
  const seqLen = seqStr.length
  const circular = Boolean(activeRecordData.circular)
  const isReadOnly = !docSession || docSession.readOnly

  const hasInitialRange =
    initial?.start !== undefined ||
    initial?.end !== undefined ||
    (currentSelection.start >= 0 && currentSelection.end >= 0)
  let mode: 'replace' | 'insert' = initial?.mode ?? (hasInitialRange ? 'replace' : 'insert')

  const initStart0 = initial?.start ?? (currentSelection.start >= 0 ? currentSelection.start : 0)
  const initEnd0 =
    initial?.end ??
    (currentSelection.end >= 0 ? currentSelection.end : Math.max(0, Math.min(seqLen - 1, initStart0)))
  const initPos =
    initial?.position ??
    (currentCaret >= 0
      ? currentCaret
      : currentSelection.end >= 0
        ? currentSelection.end + 1
        : seqLen)

  let lastLoadedSlice =
    mode === 'replace' ? extractSubsequence(seqStr, initStart0, initEnd0, circular) : ''

  featureModal.replaceChildren()

  const modalHead = el('div', 'modal-head')
  const titleWrap = el('div', 'modal-title-wrap')
  const titleEl = el('h2', 'modal-title', m.seqModalTitle)
  titleEl.id = 'feature-modal-title'
  titleWrap.append(titleEl)

  const closeBtn = el('button', 'modal-close-btn', '×')
  closeBtn.type = 'button'
  closeBtn.title = m.closeLabel
  closeBtn.setAttribute('aria-label', m.closeLabel)
  closeBtn.addEventListener('click', () => closeFeatureModal())
  modalHead.append(titleWrap, closeBtn)
  featureModal.append(modalHead)

  const form = el('form', 'edit-form')
  form.noValidate = true

  if (isReadOnly) {
    form.append(el('div', 'edit-readonly-banner', m.readOnlyEditNotice))
  }

  const modeTabs = el('div', 'seq-mode-tabs')
  const replaceTab = el('button', 'seq-mode-tab', m.seqModeReplace)
  replaceTab.type = 'button'
  const insertTab = el('button', 'seq-mode-tab', m.seqModeInsert)
  insertTab.type = 'button'
  modeTabs.append(replaceTab, insertTab)
  form.append(modeTabs)

  const makeField = (labelText: string, control: HTMLElement) => {
    const wrap = el('label', 'edit-field')
    wrap.append(el('span', 'edit-field-label', labelText), control)
    return wrap
  }

  const startInput = el('input', 'edit-input')
  startInput.type = 'number'
  startInput.min = '1'
  startInput.max = String(seqLen)
  startInput.step = '1'
  startInput.value = String(initStart0 + 1)
  startInput.disabled = isReadOnly

  const endInput = el('input', 'edit-input')
  endInput.type = 'number'
  endInput.min = '1'
  endInput.max = String(seqLen)
  endInput.step = '1'
  endInput.value = String(initEnd0 + 1)
  endInput.disabled = isReadOnly

  const replaceCoordsRow = el('div', 'edit-grid-2')
  replaceCoordsRow.append(makeField(m.fieldStart, startInput), makeField(m.fieldEnd, endInput))
  form.append(replaceCoordsRow)

  const posInput = el('input', 'edit-input')
  posInput.type = 'number'
  posInput.min = '0'
  posInput.max = String(seqLen)
  posInput.step = '1'
  posInput.value = String(Math.max(0, Math.min(seqLen, initPos)))
  posInput.disabled = isReadOnly

  const insertPosField = makeField(m.fieldInsertPosition, posInput)
  insertPosField.append(el('span', 'edit-seq-hint', m.insertPositionHint))
  form.append(insertPosField)

  const dnaField = el('div', 'edit-field')
  const dnaHead = el('div', 'edit-seq-head')
  dnaHead.append(el('span', 'edit-field-label', m.fieldDnaBases))
  const dnaHeadRight = el('div', 'edit-seq-actions')
  const dnaMetaSpan = el('span', 'edit-seq-meta')
  const revCompMiniBtn = el('button', 'edit-mini-btn', m.btnRevComp)
  revCompMiniBtn.type = 'button'
  revCompMiniBtn.disabled = isReadOnly
  const clearMiniBtn = el('button', 'edit-mini-btn', m.btnClearDelete)
  clearMiniBtn.type = 'button'
  clearMiniBtn.disabled = isReadOnly
  dnaHeadRight.append(dnaMetaSpan, revCompMiniBtn, clearMiniBtn)
  dnaHead.append(dnaHeadRight)

  const dnaInput = el('textarea', 'edit-textarea edit-seq-textarea')
  dnaInput.rows = 4
  dnaInput.spellcheck = false
  dnaInput.placeholder = m.dnaInputPlaceholder
  dnaInput.value = lastLoadedSlice
  dnaInput.disabled = isReadOnly

  dnaField.append(dnaHead, dnaInput)
  form.append(dnaField)

  const previewBar = el('div', 'seq-preview-bar')
  form.append(previewBar)

  const errorBox = el('div', 'edit-error')
  errorBox.hidden = true
  form.append(errorBox)

  const showError = (msg: string) => {
    errorBox.textContent = msg
    errorBox.hidden = false
  }

  const footer = el('div', 'edit-footer')
  const cancelBtn = el('button', 'modal-btn', m.cancelBtn)
  cancelBtn.type = 'button'
  cancelBtn.addEventListener('click', () => closeFeatureModal())

  const submitBtn = el('button', 'modal-btn modal-btn-primary', m.btnApplySeq)
  submitBtn.type = 'submit'
  submitBtn.disabled = isReadOnly

  footer.append(cancelBtn, submitBtn)
  form.append(footer)

  const updatePreviewAndModeUi = () => {
    replaceTab.classList.toggle('is-active', mode === 'replace')
    insertTab.classList.toggle('is-active', mode === 'insert')
    replaceCoordsRow.hidden = mode !== 'replace'
    insertPosField.hidden = mode !== 'insert'
    revCompMiniBtn.hidden = mode !== 'replace'
    clearMiniBtn.hidden = mode !== 'replace'

    const parsed = parseAndValidateDnaInput(dnaInput.value)
    dnaMetaSpan.textContent = formatDnaMetaSummary(parsed.sequence, parsed.invalidChars.length)

    previewBar.classList.remove('is-warning')
    submitBtn.className = 'modal-btn modal-btn-primary'
    submitBtn.textContent = m.btnApplySeq

    const metrics =
      parsed.sequence.length > 0 && parsed.invalidChars.length === 0
        ? computeSelectionMetrics(parsed.sequence, 0, parsed.sequence.length - 1, false)
        : null
    const gcPercent = metrics ? metrics.gcPercent : null

    if (parsed.invalidChars.length > 0) {
      previewBar.textContent = m.errInvalidDnaChars(parsed.invalidChars.join(' '))
      previewBar.classList.add('is-warning')
      previewBar.hidden = false
      return
    }

    if (mode === 'insert') {
      const pos = Number(posInput.value)
      if (!Number.isInteger(pos) || pos < 0 || pos > seqLen) {
        previewBar.textContent = m.errPositionInvalid(formatBpNumber(seqLen))
        previewBar.classList.add('is-warning')
        previewBar.hidden = false
        return
      }
      if (!parsed.sequence.length) {
        previewBar.hidden = true
        return
      }
      const dryRun = applySequenceEdit(
        { sequence: seqStr, circular, features: allFeatures },
        { kind: 'insert', position: pos, sequence: parsed.sequence },
      )
      previewBar.replaceChildren(
        el(
          'div',
          undefined,
          m.seqPreviewInsert(
            formatBpNumber(parsed.sequence.length),
            formatBpNumber(dryRun.size),
            gcPercent,
          ),
        ),
        ...(dryRun.adjustedFeatureCount > 0
          ? [el('div', undefined, m.seqImpactAdjusted(dryRun.adjustedFeatureCount))]
          : []),
      )
      previewBar.hidden = false
      return
    }

    const s1 = Number(startInput.value)
    const e1 = Number(endInput.value)
    if (
      !Number.isInteger(s1) ||
      !Number.isInteger(e1) ||
      s1 < 1 ||
      e1 < 1 ||
      s1 > seqLen ||
      e1 > seqLen ||
      (!circular && s1 > e1)
    ) {
      previewBar.textContent = m.errRangeInvalid(formatBpNumber(seqLen), circular)
      previewBar.classList.add('is-warning')
      previewBar.hidden = false
      return
    }

    const oldSpan = getRangeSpan(s1 - 1, e1 - 1, seqLen, circular)
    if (!parsed.sequence.length) {
      if (oldSpan >= seqLen) {
        previewBar.textContent = m.errDeleteEntireSequence
        previewBar.classList.add('is-warning')
        previewBar.hidden = false
        submitBtn.className = 'modal-btn modal-btn-danger'
        submitBtn.textContent = m.btnDeleteRange(formatBpNumber(oldSpan))
        return
      }
      const dryRun = applySequenceEdit(
        { sequence: seqStr, circular, features: allFeatures },
        { kind: 'delete', start: s1 - 1, end: e1 - 1 },
      )
      submitBtn.className = 'modal-btn modal-btn-danger'
      submitBtn.textContent = m.btnDeleteRange(formatBpNumber(oldSpan))
      const lines = [
        el('div', undefined, m.seqPreviewDelete(formatBpNumber(oldSpan), formatBpNumber(dryRun.size))),
      ]
      if (dryRun.removedFeatureCount > 0) {
        previewBar.classList.add('is-warning')
        lines.push(
          el(
            'div',
            undefined,
            m.seqImpactDeleted(dryRun.removedFeatureCount, dryRun.adjustedFeatureCount),
          ),
        )
      } else if (dryRun.adjustedFeatureCount > 0) {
        lines.push(el('div', undefined, m.seqImpactAdjusted(dryRun.adjustedFeatureCount)))
      }
      previewBar.replaceChildren(...lines)
      previewBar.hidden = false
      return
    }

    const dryRun = applySequenceEdit(
      { sequence: seqStr, circular, features: allFeatures },
      { kind: 'replace', start: s1 - 1, end: e1 - 1, sequence: parsed.sequence },
    )
    const lines = [
      el(
        'div',
        undefined,
        m.seqPreviewReplace(
          formatBpNumber(oldSpan),
          formatBpNumber(parsed.sequence.length),
          parsed.sequence.length - oldSpan,
          formatBpNumber(dryRun.size),
          gcPercent,
        ),
      ),
    ]
    if (dryRun.removedFeatureCount > 0) {
      previewBar.classList.add('is-warning')
      lines.push(
        el(
          'div',
          undefined,
          m.seqImpactDeleted(dryRun.removedFeatureCount, dryRun.adjustedFeatureCount),
        ),
      )
    } else if (dryRun.adjustedFeatureCount > 0) {
      lines.push(el('div', undefined, m.seqImpactAdjusted(dryRun.adjustedFeatureCount)))
    }
    previewBar.replaceChildren(...lines)
    previewBar.hidden = false
  }

  const syncSliceIfUntouched = () => {
    if (mode !== 'replace') return
    const curNorm = parseAndValidateDnaInput(dnaInput.value).sequence.toUpperCase()
    if (curNorm === lastLoadedSlice.toUpperCase()) {
      const s1 = Number(startInput.value)
      const e1 = Number(endInput.value)
      if (
        Number.isInteger(s1) &&
        Number.isInteger(e1) &&
        s1 >= 1 &&
        e1 >= 1 &&
        s1 <= seqLen &&
        e1 <= seqLen &&
        (circular || s1 <= e1)
      ) {
        lastLoadedSlice = extractSubsequence(seqStr, s1 - 1, e1 - 1, circular)
        dnaInput.value = lastLoadedSlice
      }
    }
    updatePreviewAndModeUi()
  }

  replaceTab.addEventListener('click', () => {
    if (mode === 'replace') return
    errorBox.hidden = true
    mode = 'replace'
    if (!dnaInput.value.trim()) {
      const s1 = Number(startInput.value)
      const e1 = Number(endInput.value)
      if (
        Number.isInteger(s1) &&
        Number.isInteger(e1) &&
        s1 >= 1 &&
        e1 >= 1 &&
        s1 <= seqLen &&
        e1 <= seqLen &&
        (circular || s1 <= e1)
      ) {
        lastLoadedSlice = extractSubsequence(seqStr, s1 - 1, e1 - 1, circular)
        dnaInput.value = lastLoadedSlice
      }
    }
    updatePreviewAndModeUi()
  })

  insertTab.addEventListener('click', () => {
    if (mode === 'insert') return
    errorBox.hidden = true
    mode = 'insert'
    const curNorm = parseAndValidateDnaInput(dnaInput.value).sequence.toUpperCase()
    if (curNorm === lastLoadedSlice.toUpperCase()) {
      dnaInput.value = ''
    }
    updatePreviewAndModeUi()
    if (!isReadOnly) dnaInput.focus()
  })

  revCompMiniBtn.addEventListener('click', () => {
    if (isReadOnly) return
    errorBox.hidden = true
    const parsed = parseAndValidateDnaInput(dnaInput.value)
    if (parsed.invalidChars.length > 0) {
      showError(m.errInvalidDnaChars(parsed.invalidChars.join(' ')))
      dnaInput.focus()
      return
    }
    dnaInput.value = reverseComplement(parsed.sequence)
    updatePreviewAndModeUi()
  })

  clearMiniBtn.addEventListener('click', () => {
    if (isReadOnly) return
    errorBox.hidden = true
    dnaInput.value = ''
    updatePreviewAndModeUi()
    dnaInput.focus()
  })

  startInput.addEventListener('input', syncSliceIfUntouched)
  endInput.addEventListener('input', syncSliceIfUntouched)
  posInput.addEventListener('input', updatePreviewAndModeUi)
  dnaInput.addEventListener('input', () => {
    errorBox.hidden = true
    updatePreviewAndModeUi()
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (isReadOnly || !activeRecordData || !currentContent) return
    errorBox.hidden = true

    const parsed = parseAndValidateDnaInput(dnaInput.value)
    if (parsed.invalidChars.length > 0) {
      showError(m.errInvalidDnaChars(parsed.invalidChars.join(' ')))
      dnaInput.focus()
      return
    }

    if (mode === 'insert') {
      const pos = Number(posInput.value)
      if (!Number.isInteger(pos) || pos < 0 || pos > seqLen) {
        showError(m.errPositionInvalid(formatBpNumber(seqLen)))
        posInput.focus()
        return
      }
      if (!parsed.sequence.length) {
        showError(m.errEmptyInsert)
        dnaInput.focus()
        return
      }
      const ok = commitSequenceEdit(
        { kind: 'insert', position: pos, sequence: parsed.sequence },
        { selectResult: true, toastText: m.toastInserted(formatBpNumber(parsed.sequence.length)) },
      )
      if (ok) closeFeatureModal()
      return
    }

    const s1 = Number(startInput.value)
    const e1 = Number(endInput.value)
    if (
      !Number.isInteger(s1) ||
      !Number.isInteger(e1) ||
      s1 < 1 ||
      e1 < 1 ||
      s1 > seqLen ||
      e1 > seqLen ||
      (!circular && s1 > e1)
    ) {
      showError(m.errRangeInvalid(formatBpNumber(seqLen), circular))
      startInput.focus()
      return
    }

    const oldSpan = getRangeSpan(s1 - 1, e1 - 1, seqLen, circular)
    if (!parsed.sequence.length) {
      if (oldSpan >= seqLen) {
        showError(m.errDeleteEntireSequence)
        dnaInput.focus()
        return
      }
      const ok = commitSequenceEdit(
        { kind: 'delete', start: s1 - 1, end: e1 - 1 },
        { toastText: m.toastDeleted(formatBpNumber(oldSpan)) },
      )
      if (ok) closeFeatureModal()
      return
    }

    const ok = commitSequenceEdit(
      { kind: 'replace', start: s1 - 1, end: e1 - 1, sequence: parsed.sequence },
      {
        selectResult: true,
        toastText: m.toastReplaced(
          formatBpNumber(oldSpan),
          formatBpNumber(parsed.sequence.length),
        ),
      },
    )
    if (ok) closeFeatureModal()
  })

  updatePreviewAndModeUi()
  featureModal.append(form)
  featureModalBackdrop.hidden = false
  if (!isReadOnly) {
    dnaInput.focus()
    dnaInput.select()
  }
}

function closeEditor() {
  closePopovers()
  closeFeatureModal()
  editor?.close()
  editor = undefined
  activeRecordData = undefined
  allFeatures = []
  hiddenFeatureIds.clear()
  hiddenFeatureTypes.clear()
  featureSearchQuery = ''
  activeTypeFilter = null
  updateSelectionAndCaretState({ start: -1, end: -1 }, -1)
  viewer.replaceChildren()
  headerBar.hidden = true
  updateEditControls()
}

function showRecord(index: number) {
  closeEditor()
  activeRecordIndex = index
  const record = records[index]
  const rawSequenceData = record?.parsedSequence
  if (!record?.success || !rawSequenceData?.sequence) return

  const m = getMessages()
  enforceLightTheme()
  setStatus(warnings.join(m.warningSeparator))

  allFeatures = assignStableFeatureIds(rawSequenceData.features)
  hideFullLengthSource = true
  activeRecordData = {
    ...rawSequenceData,
    features: allFeatures,
  }
  const initialFeatures = getVisibleFeatures()
  updateHeaderMetadata(activeRecordData)

  const mount = document.createElement('div')
  mount.className = 'viewer-mount'
  viewer.append(mount)

  const mapPanel = rawSequenceData.circular
    ? { id: 'circular', name: m.tabCircularMap, active: true }
    : { id: 'rail', name: m.tabLinearMap, active: true }

  const prependShowAll = (items: unknown[]) => {
    const hiddenCount = getHiddenCount()
    if (hiddenCount <= 0) return items
    return [
      {
        text: getMessages().ctxShowAllHidden(hiddenCount),
        onClick: () => showAllFeatures(),
      },
      '--',
      ...items,
    ]
  }

  const editorOptions = {
    editorName: 'PlasmidViewer',
    readOnly: true,
    disableSetReadOnly: true,
    allowPanelTabDraggable: false,
    showMenuBar: false,
    ToolBarProps: { toolList: ['findTool'] },
    StatusBarProps: { showReadOnly: false },
    onSelectionOrCaretChanged: ({
      selectionLayer,
      caretPosition,
    }: {
      selectionLayer?: { start: number; end: number }
      caretPosition?: number
    }) => {
      updateSelectionAndCaretState(selectionLayer, caretPosition)
    },
    doubleClickOverrides: {
      featureDoubleClicked: ({
        annotation,
        event,
      }: {
        annotation?: FeatureLike
        event?: Event
      }) => {
        event?.preventDefault?.()
        event?.stopPropagation?.()
        const target = findCanonicalFeature(annotation)
        if (target) {
          openFeatureEditor(target)
        }
        return true
      },
    },
    rightClickOverrides: {
      featureRightClicked: (
        items: unknown[],
        opts: { annotation?: FeatureLike },
      ) => {
        const msg = getMessages()
        const target = findCanonicalFeature(opts?.annotation)
        if (!target) return cleanMenuSeparators(items)

        const displayName = target.name || target.type || msg.untitledSequence
        const hiddenCount = getHiddenCount()
        const customItems: unknown[] = [
          {
            text: msg.ctxEditFeature(displayName),
            onClick: () => openFeatureEditor(target),
          },
          {
            text: msg.ctxHideFeature(displayName),
            onClick: () => hideSingleFeature(target),
          },
          ...(target.type
            ? [
                {
                  text: msg.ctxHideFeatureType(target.type),
                  onClick: () => hideFeatureType(target.type!),
                },
              ]
            : []),
          {
            text: msg.ctxFeatureDetails,
            onClick: () => openFeatureInspector(target),
          },
          ...(hiddenCount > 0
            ? [
                {
                  text: msg.ctxShowAllHidden(hiddenCount),
                  onClick: () => showAllFeatures(),
                },
              ]
            : []),
          '--',
        ]
        return [...customItems, ...cleanMenuSeparators(items)]
      },
      backgroundRightClicked: (items: unknown[], opts?: { nearestCaretPos?: number }) => {
        const cleaned = prependShowAll(cleanMenuSeparators(items))
        if (!canEditDocument()) return cleaned
        const pos =
          typeof opts?.nearestCaretPos === 'number' && opts.nearestCaretPos >= 0
            ? opts.nearestCaretPos
            : currentCaret >= 0
              ? currentCaret
              : 0
        return [
          {
            text: getMessages().ctxInsertSequenceHere,
            onClick: () => openSequenceEditor({ mode: 'insert', position: pos }),
          },
          '--',
          ...cleaned,
        ]
      },
      selectionLayerRightClicked: (items: unknown[]) => {
        const cleaned = prependShowAll(cleanMenuSeparators(items))
        if (
          !canEditDocument() ||
          currentSelection.start < 0 ||
          currentSelection.end < 0 ||
          !activeRecordData
        ) {
          return cleaned
        }
        const msg = getMessages()
        const seqLen = getRecordSeqLen(activeRecordData)
        const circular = Boolean(activeRecordData.circular)
        const sel = { start: currentSelection.start, end: currentSelection.end }
        const selSpan = getRangeSpan(sel.start, sel.end, seqLen, circular)
        const customItems: unknown[] = [
          {
            text: msg.ctxEditSequence,
            onClick: () => openSequenceEditor({ mode: 'replace', start: sel.start, end: sel.end }),
          },
          {
            text: msg.ctxReverseComplementSelection,
            onClick: () => {
              commitSequenceEdit(
                { kind: 'reverseComplement', start: sel.start, end: sel.end },
                { selectResult: true, toastText: msg.toastRevComp(formatBpNumber(selSpan)) },
              )
            },
          },
          ...(selSpan < seqLen
            ? [
                {
                  text: msg.ctxDeleteSelection,
                  onClick: () => {
                    commitSequenceEdit(
                      { kind: 'delete', start: sel.start, end: sel.end },
                      { toastText: msg.toastDeleted(formatBpNumber(selSpan)) },
                    )
                  },
                },
              ]
            : []),
          '--',
        ]
        return [...customItems, ...cleaned]
      },
    },
    panelMap: {
      circular: {
        comp: GeneiousCircularView,
        panelSpecificProps: ['extraAnnotationProps'],
      },
      rail: {
        comp: GeneiousLinearView,
        panelSpecificProps: ['extraAnnotationProps'],
      },
    },
    minHeight: 140,
  }

  editor = createVectorEditor(mount, editorOptions)
  editor.updateEditor({
    sequenceData: {
      ...activeRecordData,
      features: initialFeatures,
    },
    sequenceDataHistory: {},
    selectionLayer: { start: -1, end: -1 },
    caretPosition: -1,
    readOnly: true,
    panelsShown: [[{ id: 'sequence', name: m.tabSequence, active: true }], [mapPanel]],
    annotationVisibility: {
      features: true,
      sequence: true,
      cutsites: layerVisibility.cutsites,
      cutsitesInSequence: layerVisibility.cutsites,
      orfs: layerVisibility.orfs,
      translations: layerVisibility.translations,
      cdsFeatureTranslations: layerVisibility.translations,
      primers: layerVisibility.primers,
    },
  })
}

async function renderDocument(content: EditorContent) {
  const revision = ++documentRevision
  const format = content.kind === 'bytes' ? 'SnapGene' : 'GenBank'
  const m = getMessages()
  undoStack = []
  redoStack = []
  currentContent = content
  closeEditor()
  records = []
  warnings = []
  recordBar.hidden = true
  setStatus(m.readingFormat(format))

  try {
    // The browser parser expects a Blob or File and Orca hands us an ArrayBuffer.
    const parsed: ParsedRecord[] = content.kind === 'bytes'
      ? await readSnapGene(content.bytes)
      : genbankToJson(content.text)
    if (revision !== documentRevision) return

    records = parsed.filter((record) => record.success && record.parsedSequence?.sequence)
    warnings = [...new Set(parsed.flatMap((record) => record.messages ?? []))]
    if (!records.length) {
      setStatus(warnings.join(m.warningSeparator) || m.noSequenceInFormat(format))
      return
    }
    recordSelect.replaceChildren(...records.map((record, index) => new Option(
      `${index + 1}. ${record.parsedSequence?.name || m.untitledRecord}`,
      String(index),
    )))
    recordBar.hidden = records.length < 2
    showRecord(0)
  } catch {
    if (revision !== documentRevision) return
    closeEditor()
    recordBar.hidden = true
    setStatus(m.cannotDisplayFormat(format))
  }
}

async function readSnapGene(bytes: ArrayBuffer): Promise<ParsedRecord[]> {
  const m = getMessages()
  const view = new DataView(bytes)
  if (view.byteLength < 19
    || view.getUint8(0) !== 9
    || view.getUint32(1) !== 14
    || new TextDecoder().decode(new Uint8Array(bytes, 5, 8)) !== 'SnapGene') {
    return [{ success: false, messages: [m.snapgeneInvalidHeader] }]
  }

  // A truncated packet can otherwise be accepted as a shorter sequence by the parser.
  for (let offset = 19; offset < view.byteLength;) {
    if (offset + 5 > view.byteLength) {
      return [{ success: false, messages: [m.snapgeneTruncatedPacket] }]
    }
    offset += 5 + view.getUint32(offset + 1)
    if (offset > view.byteLength) {
      return [{ success: false, messages: [m.snapgeneTruncatedPacket] }]
    }
  }

  const parsed: ParsedRecord[] | undefined = await snapgeneToJson(new Blob([bytes]))
  return parsed ?? []
}

function isRealFormInput(target: EventTarget | null): boolean {
  const node = target as HTMLElement | null
  if (!node) return false
  if (node.classList?.contains('clipboard') && node.closest('.veVectorInteractionWrapper')) {
    return false
  }
  if (node.isContentEditable) return true
  const tag = node.tagName?.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select'
}

function isInSequencePanel(target: EventTarget | null): boolean {
  if (isRealFormInput(target)) return false
  const elTarget = target as Element | null
  if (elTarget?.closest?.('.veVectorInteractionWrapper')) return true
  const active = document.activeElement as Element | null
  return Boolean(active && !isRealFormInput(active) && active.closest?.('.veVectorInteractionWrapper'))
}

function wireHeaderInteractions() {
  gotoForm.addEventListener('submit', (e) => {
    e.preventDefault()
    if (!editor || !activeRecordData) return
    const seqLen = getRecordSeqLen(activeRecordData)
    const parsed = parseCoordinateInput(
      gotoInput.value,
      seqLen,
      Boolean(activeRecordData.circular),
    )
    if (!parsed) {
      gotoInput.classList.add('is-invalid')
      window.setTimeout(() => gotoInput.classList.remove('is-invalid'), 900)
      return
    }
    gotoInput.classList.remove('is-invalid')
    if (parsed.kind === 'caret') {
      editor.updateEditor({
        caretPosition: parsed.position,
        selectionLayer: { start: -1, end: -1 },
      })
      updateSelectionAndCaretState({ start: -1, end: -1 }, parsed.position)
    } else {
      const selection = { start: parsed.start, end: parsed.end }
      editor.updateEditor({
        selectionLayer: selection,
        caretPosition: -1,
      })
      updateSelectionAndCaretState(selection, -1)
    }
  })

  gotoInput.addEventListener('input', () => {
    gotoInput.classList.remove('is-invalid')
  })

  undoBtn.addEventListener('click', () => performUndo())
  redoBtn.addEventListener('click', () => performRedo())
  editSeqBtn.addEventListener('click', () => {
    closePopovers()
    openSequenceEditor()
  })

  layersBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const willOpen = layersPopover.hidden
    closePopovers()
    if (willOpen) {
      renderLayersPopover()
      layersPopover.hidden = false
      layersBtn.setAttribute('aria-expanded', 'true')
      layersBtn.classList.add('is-open')
    }
  })

  featuresBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    const willOpen = featuresPopover.hidden
    closePopovers()
    if (willOpen) {
      renderFeaturesPopover()
      featuresPopover.hidden = false
      featuresBtn.setAttribute('aria-expanded', 'true')
      featuresBtn.classList.add('is-open')
    }
  })

  featureModalBackdrop.addEventListener('click', (e) => {
    if (e.target === featureModalBackdrop) {
      closeFeatureModal()
    }
  })

  document.addEventListener('pointerdown', (e) => {
    const target = e.target as Element | null
    if (!target?.closest('.header-popover-wrap')) {
      closePopovers()
    }
  })

  // Handle Escape + global in-frame Undo/Redo shortcuts (capture phase).
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        if (!featureModalBackdrop.hidden) {
          closeFeatureModal()
          return
        }
        if (!layersPopover.hidden || !featuresPopover.hidden) {
          closePopovers()
        }
        return
      }

      if (!featureModalBackdrop.hidden || isRealFormInput(e.target) || !canEditDocument()) {
        return
      }
      const mod = e.metaKey || e.ctrlKey
      if (!mod || e.altKey) return
      const keyLower = e.key.toLowerCase()
      if (keyLower === 'z' && !e.shiftKey) {
        e.preventDefault()
        e.stopPropagation()
        performUndo()
      } else if ((keyLower === 'z' && e.shiftKey) || (keyLower === 'y' && !e.shiftKey)) {
        e.preventDefault()
        e.stopPropagation()
        performRedo()
      }
    },
    true,
  )

  // Capture inline typing and deletion inside OVE's sequence view before Combokeys runs.
  viewer.addEventListener(
    'keydown',
    (e) => {
      if (!featureModalBackdrop.hidden || !layersPopover.hidden || !featuresPopover.hidden) {
        return
      }
      if (!isInSequencePanel(e.target) || e.metaKey || e.ctrlKey || e.altKey) {
        return
      }

      const m = getMessages()
      const hasSel = currentSelection.start >= 0 && currentSelection.end >= 0
      const hasCaret = currentCaret >= 0

      if (/^[atgcn]$/i.test(e.key) && canEditDocument() && activeRecordData && (hasSel || hasCaret)) {
        e.preventDefault()
        e.stopPropagation()
        const base = e.key.toUpperCase()
        if (hasSel) {
          commitSequenceEdit({
            kind: 'replace',
            start: currentSelection.start,
            end: currentSelection.end,
            sequence: base,
          })
        } else {
          commitSequenceEdit({
            kind: 'insert',
            position: currentCaret,
            sequence: base,
          })
        }
        return
      }

      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        canEditDocument() &&
        activeRecordData &&
        (hasSel || hasCaret)
      ) {
        e.preventDefault()
        e.stopPropagation()
        const seqLen = getRecordSeqLen(activeRecordData)
        const circular = Boolean(activeRecordData.circular)
        if (hasSel) {
          const span = getRangeSpan(currentSelection.start, currentSelection.end, seqLen, circular)
          if (span >= seqLen) {
            showToast(m.toastCannotDeleteAll, 'warn')
            return
          }
          commitSequenceEdit({
            kind: 'delete',
            start: currentSelection.start,
            end: currentSelection.end,
          })
          return
        }
        if (seqLen <= 1) {
          showToast(m.toastCannotDeleteAll, 'warn')
          return
        }
        const delIdx =
          e.key === 'Backspace'
            ? currentCaret > 0
              ? currentCaret - 1
              : circular
                ? seqLen - 1
                : -1
            : currentCaret < seqLen
              ? currentCaret
              : circular
                ? 0
                : -1
        if (delIdx >= 0) {
          commitSequenceEdit({ kind: 'delete', start: delIdx, end: delIdx })
        }
        return
      }

      // Suppress OVE's English "Read-Only" toasts on unhandled printable keys in the sequence panel.
      if (e.key.length === 1) {
        e.stopPropagation()
      }
    },
    true,
  )

  viewer.addEventListener(
    'paste',
    (e) => {
      if (
        !featureModalBackdrop.hidden ||
        !isInSequencePanel(e.target) ||
        !canEditDocument() ||
        !activeRecordData ||
        (currentSelection.start < 0 && currentCaret < 0)
      ) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const m = getMessages()
      const raw = e.clipboardData?.getData('text/plain') || ''
      const parsed = parseAndValidateDnaInput(raw)
      if (parsed.invalidChars.length > 0) {
        showToast(m.errInvalidDnaChars(parsed.invalidChars.join(' ')), 'warn')
        return
      }
      if (!parsed.sequence.length) {
        showToast(m.toastClipboardNoDna, 'warn')
        return
      }

      const seqLen = getRecordSeqLen(activeRecordData)
      const circular = Boolean(activeRecordData.circular)
      if (currentSelection.start >= 0 && currentSelection.end >= 0) {
        const oldLen = getRangeSpan(currentSelection.start, currentSelection.end, seqLen, circular)
        commitSequenceEdit(
          {
            kind: 'replace',
            start: currentSelection.start,
            end: currentSelection.end,
            sequence: parsed.sequence,
          },
          {
            selectResult: true,
            toastText: m.toastReplaced(formatBpNumber(oldLen), formatBpNumber(parsed.sequence.length)),
          },
        )
      } else if (currentCaret >= 0) {
        commitSequenceEdit(
          {
            kind: 'insert',
            position: currentCaret,
            sequence: parsed.sequence,
          },
          {
            selectResult: true,
            toastText: m.toastInserted(formatBpNumber(parsed.sequence.length)),
          },
        )
      }
    },
    true,
  )

  viewer.addEventListener(
    'cut',
    (e) => {
      if (
        !featureModalBackdrop.hidden ||
        !isInSequencePanel(e.target) ||
        !canEditDocument() ||
        !activeRecordData ||
        currentSelection.start < 0 ||
        currentSelection.end < 0
      ) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const m = getMessages()
      const seqLen = getRecordSeqLen(activeRecordData)
      const circular = Boolean(activeRecordData.circular)
      const span = getRangeSpan(currentSelection.start, currentSelection.end, seqLen, circular)
      if (span >= seqLen) {
        showToast(m.toastCannotDeleteAll, 'warn')
        return
      }
      const dna = extractSubsequence(
        activeRecordData.sequence,
        currentSelection.start,
        currentSelection.end,
        circular,
      )
      if (e.clipboardData) {
        e.clipboardData.setData('text/plain', dna)
      } else {
        void copyText(dna)
      }
      commitSequenceEdit(
        {
          kind: 'delete',
          start: currentSelection.start,
          end: currentSelection.end,
        },
        { toastText: m.toastDeleted(formatBpNumber(span)) },
      )
    },
    true,
  )
}

async function start() {
  enforceLightTheme()
  setUiLocale(window.orca?.locale)
  applyStaticTranslations()
  wireHeaderInteractions()

  const host = window.orca
  if (!host?.document) {
    setStatus(getMessages().openInOrcaDesktop)
    return
  }
  const doc = await host.document.session<EditorContent>({
    decode: (content) => content,
    encode: (content) => content,
  })
  docSession = doc
  setUiLocale(host.locale)
  applyStaticTranslations()
  const theme = host.on('theme', () => enforceLightTheme())
  enforceLightTheme()
  recordSelect.addEventListener('change', () => {
    undoStack = []
    redoStack = []
    showRecord(Number(recordSelect.value))
  })
  const replacement = doc.onReplace((content) => { void renderDocument(content) })
  void renderDocument(doc.value)
  window.addEventListener('pagehide', () => {
    documentRevision++
    docSession = undefined
    replacement.dispose()
    theme.dispose()
    doc.dispose()
    closeEditor()
  }, { once: true })
}

void start().catch(() => setStatus(getMessages().cannotReadFromOrca))
