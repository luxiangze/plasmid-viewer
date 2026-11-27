export type UiLocale = 'en' | 'zh'

export interface UiMessages {
  recordLabel: string
  loadingSequenceDocument: string
  viewerAriaLabel: string
  untitledSequence: string
  untitledRecord: string
  topologyCircular: string
  topologyLinear: string
  headerMeta: (formattedBp: string, featureCount: number) => string
  tabSequence: string
  tabCircularMap: string
  tabLinearMap: string
  warningSeparator: string
  readingFormat: (format: string) => string
  noSequenceInFormat: (format: string) => string
  cannotDisplayFormat: (format: string) => string
  snapgeneInvalidHeader: string
  snapgeneTruncatedPacket: string
  openInOrcaDesktop: string
  cannotReadFromOrca: string
  untitledPlasmid: string
  untitledLinearSequence: string
  linearBpSummary: (formattedBp: string) => string
  selectedRange: (start: string, end: string, span: string) => string
  minimapTitle: string
  circularControlsAria: string
  linearControlsAria: string
  zoomOut: string
  zoomIn: string
  zoomSliderAria: string
  toggleOverviewCircularTitle: string
  toggleOverviewLinearTitle: string
  toggleBaseLevelTitle: string
  btnOverview: string
  btnBases: string
  scrollLeftTitle: string
  scrollRightTitle: string
  rotateCcwTitle: string
  rotateCwTitle: string
  resetViewTitle: string
  btnReset: string
  directionNone: string
  directionForward: string
  directionReverse: string
}

const EN_MESSAGES: UiMessages = {
  recordLabel: 'Record',
  loadingSequenceDocument: 'Loading sequence document…',
  viewerAriaLabel: 'Sequence and map',
  untitledSequence: 'Untitled Sequence',
  untitledRecord: 'Untitled Record',
  topologyCircular: 'Circular',
  topologyLinear: 'Linear',
  headerMeta: (formattedBp, featureCount) =>
    `${formattedBp} bp · ${featureCount} ${featureCount === 1 ? 'feature' : 'features'}`,
  tabSequence: 'Sequence',
  tabCircularMap: 'Circular Map',
  tabLinearMap: 'Linear Map',
  warningSeparator: '; ',
  readingFormat: (format) => `Reading ${format} document…`,
  noSequenceInFormat: (format) => `No displayable ${format} sequence found in this document.`,
  cannotDisplayFormat: (format) => `Unable to display this ${format} document.`,
  snapgeneInvalidHeader: 'File is missing a valid SnapGene header.',
  snapgeneTruncatedPacket: 'SnapGene file contains an incomplete data packet.',
  openInOrcaDesktop: 'Please open this file in an Orca desktop editor tab.',
  cannotReadFromOrca: 'Unable to read document from Orca.',
  untitledPlasmid: 'Untitled Plasmid',
  untitledLinearSequence: 'Untitled Linear Sequence',
  linearBpSummary: (formattedBp) => `${formattedBp} bp · Linear`,
  selectedRange: (start, end, span) => `Selected ${start}..${end} · ${span} bp`,
  minimapTitle: 'Click minimap to jump to position',
  circularControlsAria: 'Map zoom and rotation',
  linearControlsAria: 'Map zoom controls',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  zoomSliderAria: 'Map zoom level',
  toggleOverviewCircularTitle: 'Return to circular overview',
  toggleOverviewLinearTitle: 'Return to linear overview',
  toggleBaseLevelTitle: 'Zoom to base-pair view',
  btnOverview: 'Full',
  btnBases: 'Bases',
  scrollLeftTitle: 'Scroll sequence left',
  scrollRightTitle: 'Scroll sequence right',
  rotateCcwTitle: 'Rotate 30° counter-clockwise',
  rotateCwTitle: 'Rotate 30° clockwise',
  resetViewTitle: 'Reset view',
  btnReset: 'Reset',
  directionNone: 'Undirected',
  directionForward: "Forward 5'→3'",
  directionReverse: "Reverse 3'←5'",
}

const ZH_MESSAGES: UiMessages = {
  recordLabel: '记录',
  loadingSequenceDocument: '正在读取序列文档…',
  viewerAriaLabel: '序列和图谱',
  untitledSequence: '未命名序列',
  untitledRecord: '未命名记录',
  topologyCircular: '环形',
  topologyLinear: '线性',
  headerMeta: (formattedBp, featureCount) => `${formattedBp} bp · ${featureCount} 个注释`,
  tabSequence: '序列',
  tabCircularMap: '环形图谱',
  tabLinearMap: '线性图谱',
  warningSeparator: '；',
  readingFormat: (format) => `正在读取 ${format} 文档…`,
  noSequenceInFormat: (format) => `文档中没有可显示的 ${format} 序列。`,
  cannotDisplayFormat: (format) => `无法显示这份 ${format} 文档。`,
  snapgeneInvalidHeader: '文件缺少有效的 SnapGene 文件头。',
  snapgeneTruncatedPacket: 'SnapGene 文件的数据块不完整。',
  openInOrcaDesktop: '请在 Orca 桌面版的编辑器标签页中打开。',
  cannotReadFromOrca: '无法从 Orca 读取文档。',
  untitledPlasmid: '未命名质粒',
  untitledLinearSequence: '未命名线性序列',
  linearBpSummary: (formattedBp) => `${formattedBp} bp · 线性`,
  selectedRange: (start, end, span) => `已选 ${start}..${end} · ${span} bp`,
  minimapTitle: '点击小地图快速跳转位置',
  circularControlsAria: '图谱缩放与旋转',
  linearControlsAria: '图谱缩放控制',
  zoomOut: '缩小',
  zoomIn: '放大',
  zoomSliderAria: '图谱缩放比例',
  toggleOverviewCircularTitle: '返回环形全貌',
  toggleOverviewLinearTitle: '返回线性全貌',
  toggleBaseLevelTitle: '放大到碱基序列视角',
  btnOverview: '全貌',
  btnBases: '碱基',
  scrollLeftTitle: '向左滚动序列',
  scrollRightTitle: '向右滚动序列',
  rotateCcwTitle: '逆时针旋转 30°',
  rotateCwTitle: '顺时针旋转 30°',
  resetViewTitle: '重置视图',
  btnReset: '重置',
  directionNone: '无方向',
  directionForward: "正向 5'→3'",
  directionReverse: "反向 3'←5'",
}

const MESSAGES_BY_LOCALE: Record<UiLocale, UiMessages> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
}

/** Resolve raw BCP-47 locale tag to supported UI locale (`en` fallback). */
export function resolveUiLocale(rawLocale?: string): UiLocale {
  const candidate =
    rawLocale ?? (typeof window !== 'undefined' ? window.orca?.locale || navigator.language : '')
  return candidate?.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: UiLocale = resolveUiLocale()

/** Update active UI locale and sync `<html lang>`. */
export function setUiLocale(rawLocale?: string): UiLocale {
  currentLocale = resolveUiLocale(rawLocale)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = currentLocale === 'zh' ? 'zh-CN' : 'en'
  }
  return currentLocale
}

/** Return active UI locale. */
export function getUiLocale(): UiLocale {
  return currentLocale
}

/** Return localized UI messages for active or specified locale. */
export function getMessages(locale: UiLocale = currentLocale): UiMessages {
  return MESSAGES_BY_LOCALE[locale]
}
