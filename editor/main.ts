import { genbankToJson } from '@teselagen/bio-parsers'
import { createVectorEditor } from '@teselagen/ove'
import '@teselagen/ove/ove.css'
import './style.css'

type GenBankRecord = {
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
let records: GenBankRecord[] = []
let warnings: string[] = []

function setStatus(message: string) {
  status.textContent = message
  status.hidden = !message
}

function showRecord(index: number) {
  editor?.close()
  editor = undefined
  const record = records[index]
  const sequenceData = record?.parsedSequence
  setStatus(record?.success ? warnings.join('；') : record?.messages?.join('；') || '无法读取 GenBank 序列。')
  if (!record?.success || !sequenceData?.sequence) return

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

function renderDocument(text: string) {
  try {
    // The text session supplies GenBank content without a filename or filesystem access.
    const parsed: GenBankRecord[] = genbankToJson(text)
    records = parsed.filter((record) => record.success && record.parsedSequence?.sequence)
    warnings = records.length ? [...new Set(parsed.flatMap((record) => record.messages ?? []))] : []
    recordSelect.replaceChildren(...records.map((record, index) => new Option(
      `${index + 1}. ${record.parsedSequence?.name || '未命名记录'}`,
      String(index),
    )))
    recordBar.hidden = records.length < 2
    showRecord(0)
    if (!records.length) {
      const messages = parsed.flatMap((record) => record.messages ?? [])
      setStatus(messages.join('；') || '文档中没有可显示的 GenBank 序列。')
    }
  } catch {
    editor?.close()
    editor = undefined
    viewer.replaceChildren()
    recordBar.hidden = true
    setStatus('无法显示这份 GenBank 文档。')
  }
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
  const doc = await host.document.session()
  const theme = host.on('theme', ({ colorScheme }) => applyTheme(colorScheme))
  applyTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  recordSelect.addEventListener('change', () => showRecord(Number(recordSelect.value)))
  renderDocument(doc.value)
  const replacement = doc.onReplace(renderDocument)
  window.addEventListener('pagehide', () => {
    replacement.dispose()
    theme.dispose()
    doc.dispose()
    editor?.close()
  }, { once: true })
}

void start().catch(() => setStatus('无法从 Orca 读取文档。'))
