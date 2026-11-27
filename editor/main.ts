import type { EditorContent } from 'orca/frame'
import { genbankToJson, snapgeneToJson } from '@teselagen/bio-parsers'
import { createVectorEditor } from '@teselagen/ove'
import '@teselagen/ove/ove.css'
import './style.css'
import { GeneiousCircularView } from './GeneiousCircularView'
import { GeneiousLinearView } from './GeneiousLinearView'
import { formatBpNumber } from './mapGeometry'
import { normalizeAnnotationList, type FeatureLike } from './palette'

type SequenceDataRecord = {
  name?: string
  sequence: string
  size?: number
  circular?: boolean
  features?: FeatureLike[] | Record<string, FeatureLike>
  primers?: FeatureLike[] | Record<string, FeatureLike>
}

type ParsedRecord = {
  success: boolean
  messages?: string[]
  parsedSequence?: SequenceDataRecord
}

const viewer = document.querySelector<HTMLElement>('#viewer')!
const headerBar = document.querySelector<HTMLElement>('#viewer-header')!
const seqNameEl = document.querySelector<HTMLElement>('#seq-name')!
const seqTopologyEl = document.querySelector<HTMLElement>('#seq-topology')!
const seqMetaEl = document.querySelector<HTMLElement>('#seq-meta')!
const recordBar = document.querySelector<HTMLElement>('#records')!
const recordSelect = document.querySelector<HTMLSelectElement>('#record')!
const status = document.querySelector<HTMLElement>('#status')!

let editor: ReturnType<typeof createVectorEditor> | undefined
let records: ParsedRecord[] = []
let warnings: string[] = []
let documentRevision = 0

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

function updateHeaderMetadata(sequenceData: SequenceDataRecord | undefined) {
  if (!sequenceData?.sequence) {
    headerBar.hidden = true
    return
  }
  const len = sequenceData.size || sequenceData.sequence.length
  const featureCount = normalizeAnnotationList(sequenceData.features).length
  seqNameEl.textContent = sequenceData.name || '未命名序列'
  seqTopologyEl.textContent = sequenceData.circular ? '环形' : '线性'
  seqMetaEl.textContent = `${formatBpNumber(len)} bp · ${featureCount} 个注释`
  headerBar.hidden = false
}

function closeEditor() {
  editor?.close()
  editor = undefined
  viewer.replaceChildren()
  headerBar.hidden = true
}

function showRecord(index: number) {
  closeEditor()
  const record = records[index]
  const rawSequenceData = record?.parsedSequence
  if (!record?.success || !rawSequenceData?.sequence) return

  enforceLightTheme()
  setStatus(warnings.join('；'))
  updateHeaderMetadata(rawSequenceData)

  const mount = document.createElement('div')
  mount.className = 'viewer-mount'
  viewer.append(mount)

  const mapPanel = rawSequenceData.circular
    ? { id: 'circular', name: '环形图谱', active: true }
    : { id: 'rail', name: '线性图谱', active: true }

  const editorOptions = {
    editorName: 'PlasmidViewer',
    readOnly: true,
    disableSetReadOnly: true,
    allowPanelTabDraggable: false,
    showMenuBar: false,
    ToolBarProps: { toolList: ['findTool'] },
    StatusBarProps: { showReadOnly: false },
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
    sequenceData: rawSequenceData,
    sequenceDataHistory: {},
    selectionLayer: { start: -1, end: -1 },
    caretPosition: -1,
    readOnly: true,
    panelsShown: [[{ id: 'sequence', name: '序列', active: true }], [mapPanel]],
    annotationVisibility: {
      features: true,
      sequence: true,
      cutsites: false,
      orfs: false,
      translations: false,
    },
  })
}

async function renderDocument(content: EditorContent) {
  const revision = ++documentRevision
  const format = content.kind === 'bytes' ? 'SnapGene' : 'GenBank'
  closeEditor()
  records = []
  warnings = []
  recordBar.hidden = true
  setStatus(`正在读取 ${format} 文档…`)

  try {
    // The browser parser expects a Blob or File and Orca hands us an ArrayBuffer.
    const parsed: ParsedRecord[] = content.kind === 'bytes'
      ? await readSnapGene(content.bytes)
      : genbankToJson(content.text)
    if (revision !== documentRevision) return

    records = parsed.filter((record) => record.success && record.parsedSequence?.sequence)
    warnings = [...new Set(parsed.flatMap((record) => record.messages ?? []))]
    if (!records.length) {
      setStatus(warnings.join('；') || `文档中没有可显示的 ${format} 序列。`)
      return
    }
    recordSelect.replaceChildren(...records.map((record, index) => new Option(
      `${index + 1}. ${record.parsedSequence?.name || '未命名记录'}`,
      String(index),
    )))
    recordBar.hidden = records.length < 2
    showRecord(0)
  } catch {
    if (revision !== documentRevision) return
    closeEditor()
    recordBar.hidden = true
    setStatus(`无法显示这份 ${format} 文档。`)
  }
}

async function readSnapGene(bytes: ArrayBuffer): Promise<ParsedRecord[]> {
  const view = new DataView(bytes)
  if (view.byteLength < 19
    || view.getUint8(0) !== 9
    || view.getUint32(1) !== 14
    || new TextDecoder().decode(new Uint8Array(bytes, 5, 8)) !== 'SnapGene') {
    return [{ success: false, messages: ['文件缺少有效的 SnapGene 文件头。'] }]
  }

  // A truncated packet can otherwise be accepted as a shorter sequence by the parser.
  for (let offset = 19; offset < view.byteLength;) {
    if (offset + 5 > view.byteLength) {
      return [{ success: false, messages: ['SnapGene 文件的数据块不完整。'] }]
    }
    offset += 5 + view.getUint32(offset + 1)
    if (offset > view.byteLength) {
      return [{ success: false, messages: ['SnapGene 文件的数据块不完整。'] }]
    }
  }

  const parsed: ParsedRecord[] | undefined = await snapgeneToJson(new Blob([bytes]))
  return parsed ?? []
}

async function start() {
  enforceLightTheme()

  const host = window.orca
  if (!host?.document) {
    setStatus('请在 Orca 桌面版的编辑器标签页中打开。')
    return
  }
  const doc = await host.document.session<EditorContent>({
    decode: (content) => content,
    encode: () => { throw new Error('The plasmid viewer is read-only') },
  })
  const theme = host.on('theme', () => enforceLightTheme())
  enforceLightTheme()
  recordSelect.addEventListener('change', () => showRecord(Number(recordSelect.value)))
  const replacement = doc.onReplace((content) => { void renderDocument(content) })
  void renderDocument(doc.value)
  window.addEventListener('pagehide', () => {
    documentRevision++
    replacement.dispose()
    theme.dispose()
    doc.dispose()
    closeEditor()
  }, { once: true })
}

void start().catch(() => setStatus('无法从 Orca 读取文档。'))
