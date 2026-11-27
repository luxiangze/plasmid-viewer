import type { EditorContent } from 'orca/frame'
import { genbankToJson, snapgeneToJson } from '@teselagen/bio-parsers'
import { createVectorEditor } from '@teselagen/ove'
import '@teselagen/ove/ove.css'
import './style.css'

type ParsedRecord = {
  success: boolean
  messages?: string[]
  parsedSequence?: {
    name?: string
    sequence: string
    circular?: boolean
  }
}

const viewer = document.querySelector<HTMLElement>('#viewer')!
const recordBar = document.querySelector<HTMLElement>('#records')!
const recordSelect = document.querySelector<HTMLSelectElement>('#record')!
const status = document.querySelector<HTMLElement>('#status')!

let editor: ReturnType<typeof createVectorEditor> | undefined
let records: ParsedRecord[] = []
let warnings: string[] = []
let documentRevision = 0

function setStatus(message: string) {
  status.textContent = message
  status.hidden = !message
}

function closeEditor() {
  editor?.close()
  editor = undefined
  viewer.replaceChildren()
}

function showRecord(index: number) {
  closeEditor()
  const record = records[index]
  const sequenceData = record?.parsedSequence
  if (!record?.success || !sequenceData?.sequence) return
  setStatus(warnings.join('；'))

  const mount = document.createElement('div')
  mount.className = 'viewer-mount'
  viewer.append(mount)
  const map = sequenceData.circular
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
    minHeight: 140,
  }
  editor = createVectorEditor(mount, editorOptions)
  editor.updateEditor({
    sequenceData,
    sequenceDataHistory: {},
    selectionLayer: { start: -1, end: -1 },
    caretPosition: -1,
    readOnly: true,
    panelsShown: [[map], [{ id: 'sequence', name: '序列', active: true }]],
    annotationVisibility: { features: true, sequence: true, cutsites: false, orfs: false, translations: false },
  })
}

async function renderDocument(content: EditorContent) {
  const revision = ++documentRevision
  const format = content.kind === 'bytes' ? 'SnapGene' : 'GenBank'
  closeEditor()
  records = []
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

function applyTheme(colorScheme: 'light' | 'dark') {
  document.body.classList.toggle('bp3-dark', colorScheme === 'dark')
  document.documentElement.style.colorScheme = colorScheme
}

async function start() {
  const host = window.orca
  if (!host?.document) {
    setStatus('请在 Orca 桌面版的编辑器标签页中打开。')
    return
  }
  const doc = await host.document.session<EditorContent>({
    decode: (content) => content,
    encode: () => { throw new Error('The plasmid viewer is read-only') },
  })
  const theme = host.on('theme', ({ colorScheme }) => applyTheme(colorScheme))
  applyTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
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
