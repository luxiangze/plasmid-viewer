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
  headerMetaVisible: (formattedBp: string, visibleCount: number, totalCount: number) => string
  selectionMetricsSummary: (
    start: string,
    end: string,
    lengthBp: string,
    gcPercent: number,
    tmCelsius: number | null,
  ) => string
  gotoPlaceholder: string
  gotoTitle: string
  gotoAria: string
  ctxHideFeature: (name: string) => string
  ctxHideFeatureType: (type: string) => string
  ctxEditFeature: (name: string) => string
  ctxFeatureDetails: string
  ctxShowAllHidden: (count: number) => string
  editFeatureBtn: string
  editModalTitle: string
  fieldName: string
  fieldType: string
  fieldStart: string
  fieldEnd: string
  fieldDirection: string
  fieldColor: string
  fieldNote: string
  fieldNotePlaceholder: string
  saveBtn: string
  cancelBtn: string
  errNameRequired: string
  errTypeRequired: string
  errRangeInvalid: (seqLen: string, circular: boolean) => string
  readOnlyEditNotice: string
  saveFailedNotice: string
  dblClickEditHint: string
  editSeqBtn: string
  editSeqTitle: string
  undoTitle: string
  redoTitle: string
  ctxEditSequence: string
  ctxInsertSequenceHere: string
  ctxReverseComplementSelection: string
  ctxDeleteSelection: string
  fieldSequenceTopStrand: string
  btnRevComp: string
  seqModifiedDelta: (delta: number) => string
  seqAutoEndHint: (start1: string, end1: string) => string
  seqModalTitle: string
  seqModeReplace: string
  seqModeInsert: string
  fieldInsertPosition: string
  insertPositionHint: string
  fieldDnaBases: string
  dnaInputPlaceholder: string
  btnClearDelete: string
  btnApplySeq: string
  btnDeleteRange: (count: string) => string
  seqPreviewReplace: (
    oldLen: string,
    newLen: string,
    delta: number,
    totalLen: string,
    gcPercent: number | null,
  ) => string
  seqPreviewDelete: (delLen: string, totalLen: string) => string
  seqPreviewInsert: (insLen: string, totalLen: string, gcPercent: number | null) => string
  seqImpactAdjusted: (count: number) => string
  seqImpactDeleted: (deletedCount: number, adjustedCount: number) => string
  errInvalidDnaChars: (chars: string) => string
  errEmptyInsert: string
  errDeleteEntireSequence: string
  errPositionInvalid: (seqLen: string) => string
  toastInserted: (count: string) => string
  toastReplaced: (oldLen: string, newLen: string) => string
  toastDeleted: (count: string) => string
  toastRevComp: (count: string) => string
  toastFeatureSaved: string
  toastUndone: string
  toastRedone: string
  toastClipboardNoDna: string
  toastCannotDeleteAll: string
  layersBtn: string
  layersTitle: string
  layerCutsites: string
  layerTranslations: string
  layerOrfs: string
  layerPrimers: string
  featuresBtn: string
  featuresHiddenBadge: (count: number) => string
  featuresSearchPlaceholder: string
  hideFullLengthSource: string
  showAllFeatures: string
  noMatchingFeatures: string
  featureShowAction: string
  featureHideAction: string
  featureInspectAction: string
  featureTypeAll: string
  inspectorTitle: string
  inspectorCoordinates: string
  inspectorLength: string
  inspectorDirection: string
  inspectorGc: string
  inspectorTm: string
  inspectorQualifiers: string
  inspectorNoQualifiers: string
  inspectorProteinSeq: string
  inspectorProteinAnnotated: string
  inspectorProteinComputed: string
  copyDna: string
  copyRevComp: string
  copyProtein: string
  copiedFeedback: string
  closeLabel: string
  cutsiteTypeLabel: string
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
  headerMetaVisible: (formattedBp, visibleCount, totalCount) =>
    visibleCount < totalCount
      ? `${formattedBp} bp · ${visibleCount}/${totalCount} features`
      : `${formattedBp} bp · ${totalCount} ${totalCount === 1 ? 'feature' : 'features'}`,
  selectionMetricsSummary: (start, end, lengthBp, gcPercent, tmCelsius) => {
    const base = `${start}..${end} · ${lengthBp} bp · GC ${gcPercent.toFixed(1)}%`
    return tmCelsius != null ? `${base} · Tm ${tmCelsius.toFixed(1)}°C` : base
  },
  gotoPlaceholder: 'Go to bp / range',
  gotoTitle: 'Enter a position (e.g. 1500) or range (e.g. 1046..1906) and press Enter',
  gotoAria: 'Go to base position or range',
  ctxHideFeature: (name) => `Hide "${name}"`,
  ctxHideFeatureType: (type) => `Hide all "${type}" features`,
  ctxEditFeature: (name) => `Edit "${name}"…`,
  ctxFeatureDetails: 'Feature Details…',
  ctxShowAllHidden: (count) => `Show all hidden features (${count})`,
  editFeatureBtn: 'Edit',
  editModalTitle: 'Edit Feature',
  fieldName: 'Name / Label',
  fieldType: 'Type',
  fieldStart: 'Start (bp)',
  fieldEnd: 'End (bp)',
  fieldDirection: 'Strand / Direction',
  fieldColor: 'Color',
  fieldNote: 'Note',
  fieldNotePlaceholder: 'Optional note or description…',
  saveBtn: 'Save',
  cancelBtn: 'Cancel',
  errNameRequired: 'Feature name cannot be empty.',
  errTypeRequired: 'Feature type cannot be empty.',
  errRangeInvalid: (seqLen, circular) =>
    circular
      ? `Coordinates must be integers between 1 and ${seqLen}.`
      : `Coordinates must be integers between 1 and ${seqLen}, with Start ≤ End.`,
  readOnlyEditNotice: 'This document is read-only; changes cannot be saved.',
  saveFailedNotice: 'Unable to save feature changes to this file.',
  dblClickEditHint: 'Double-click to edit',
  editSeqBtn: 'Edit Seq',
  editSeqTitle: 'Insert, replace, or delete DNA bases',
  undoTitle: 'Undo (⌘Z)',
  redoTitle: 'Redo (⇧⌘Z)',
  ctxEditSequence: 'Edit / Replace Sequence…',
  ctxInsertSequenceHere: 'Insert Sequence Here…',
  ctxReverseComplementSelection: 'Reverse Complement Selection',
  ctxDeleteSelection: 'Delete Selected Sequence',
  fieldSequenceTopStrand: "DNA Sequence (5'→3' top strand)",
  btnRevComp: 'RevComp',
  seqModifiedDelta: (delta) => (delta > 0 ? `+${delta} bp` : delta < 0 ? `${delta} bp` : 'Modified'),
  seqAutoEndHint: (start1, end1) => `Coordinates will auto-update to ${start1}..${end1} on save.`,
  seqModalTitle: 'Edit Sequence',
  seqModeReplace: 'Replace / Edit Range',
  seqModeInsert: 'Insert at Position',
  fieldInsertPosition: 'Insert after position (bp)',
  insertPositionHint: '0 = before bp 1',
  fieldDnaBases: "DNA Bases (5'→3')",
  dnaInputPlaceholder: 'Enter A/T/G/C/N bases or paste FASTA sequence…',
  btnClearDelete: 'Clear (Delete)',
  btnApplySeq: 'Apply',
  btnDeleteRange: (count) => `Delete ${count} bp`,
  seqPreviewReplace: (oldLen, newLen, delta, totalLen, gcPercent) => {
    const sign = delta > 0 ? `+${delta}` : `${delta}`
    const gc = gcPercent != null ? ` · GC ${gcPercent.toFixed(1)}%` : ''
    return `Replace ${oldLen} bp → ${newLen} bp (${sign} bp) · Total ${totalLen} bp${gc}`
  },
  seqPreviewDelete: (delLen, totalLen) => `Delete ${delLen} bp · Total ${totalLen} bp`,
  seqPreviewInsert: (insLen, totalLen, gcPercent) => {
    const gc = gcPercent != null ? ` · GC ${gcPercent.toFixed(1)}%` : ''
    return `Insert +${insLen} bp · Total ${totalLen} bp${gc}`
  },
  seqImpactAdjusted: (count) => `${count} ${count === 1 ? 'feature' : 'features'} adjusted`,
  seqImpactDeleted: (deletedCount, adjustedCount) =>
    adjustedCount > 0
      ? `${deletedCount} deleted · ${adjustedCount} adjusted`
      : `${deletedCount} ${deletedCount === 1 ? 'feature' : 'features'} will be deleted`,
  errInvalidDnaChars: (chars) => `Unsupported characters: ${chars} (valid IUPAC DNA: A/T/G/C/U/R/Y/S/W/K/M/B/D/H/V/N)`,
  errEmptyInsert: 'Enter at least one DNA base to insert.',
  errDeleteEntireSequence: 'Cannot delete the entire sequence.',
  errPositionInvalid: (seqLen) => `Position must be an integer between 0 and ${seqLen}.`,
  toastInserted: (count) => `Inserted ${count} bp`,
  toastReplaced: (oldLen, newLen) => `Replaced ${oldLen} bp → ${newLen} bp`,
  toastDeleted: (count) => `Deleted ${count} bp`,
  toastRevComp: (count) => `Reverse-complemented ${count} bp`,
  toastFeatureSaved: 'Feature changes saved',
  toastUndone: 'Undone',
  toastRedone: 'Redone',
  toastClipboardNoDna: 'Clipboard does not contain valid DNA bases',
  toastCannotDeleteAll: 'Cannot delete the entire sequence',
  layersBtn: 'Layers',
  layersTitle: 'Toggle sequence & map overlays',
  layerCutsites: 'Unique Restriction Sites',
  layerTranslations: 'CDS Translations',
  layerOrfs: 'Open Reading Frames (ORFs)',
  layerPrimers: 'Primers',
  featuresBtn: 'Features',
  featuresHiddenBadge: (count) => `${count} hidden`,
  featuresSearchPlaceholder: 'Filter by name, type, or note…',
  hideFullLengthSource: 'Hide full-length source feature',
  showAllFeatures: 'Show all',
  noMatchingFeatures: 'No matching features',
  featureShowAction: 'Show feature',
  featureHideAction: 'Hide feature',
  featureInspectAction: 'Inspect details',
  featureTypeAll: 'All',
  inspectorTitle: 'Feature Details',
  inspectorCoordinates: 'Coordinates',
  inspectorLength: 'Length',
  inspectorDirection: 'Strand',
  inspectorGc: 'GC Content',
  inspectorTm: 'Est. Tm',
  inspectorQualifiers: 'Qualifiers',
  inspectorNoQualifiers: 'No additional qualifiers recorded in this file.',
  inspectorProteinSeq: 'Protein Translation',
  inspectorProteinAnnotated: 'Annotated',
  inspectorProteinComputed: 'Translated',
  copyDna: 'Copy DNA',
  copyRevComp: 'Copy RevComp',
  copyProtein: 'Copy Protein',
  copiedFeedback: 'Copied',
  closeLabel: 'Close',
  cutsiteTypeLabel: 'Restriction site',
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
  headerMetaVisible: (formattedBp, visibleCount, totalCount) =>
    visibleCount < totalCount
      ? `${formattedBp} bp · ${visibleCount}/${totalCount} 个注释`
      : `${formattedBp} bp · ${totalCount} 个注释`,
  selectionMetricsSummary: (start, end, lengthBp, gcPercent, tmCelsius) => {
    const base = `已选 ${start}..${end} · ${lengthBp} bp · GC ${gcPercent.toFixed(1)}%`
    return tmCelsius != null ? `${base} · Tm ${tmCelsius.toFixed(1)}°C` : base
  },
  gotoPlaceholder: '跳转坐标 / 范围',
  gotoTitle: '输入坐标（如 1500）或范围（如 1046..1906）后按回车',
  gotoAria: '跳转到碱基坐标或范围',
  ctxHideFeature: (name) => `隐藏 "${name}"`,
  ctxHideFeatureType: (type) => `隐藏所有 "${type}" 注释`,
  ctxEditFeature: (name) => `编辑 "${name}"…`,
  ctxFeatureDetails: '查看注释详情…',
  ctxShowAllHidden: (count) => `显示全部已隐藏注释 (${count})`,
  editFeatureBtn: '编辑',
  editModalTitle: '编辑特征',
  fieldName: '名称 / 标签',
  fieldType: '类型',
  fieldStart: '起始位置 (bp)',
  fieldEnd: '结束位置 (bp)',
  fieldDirection: '方向',
  fieldColor: '颜色',
  fieldNote: '备注',
  fieldNotePlaceholder: '可选备注或说明…',
  saveBtn: '保存',
  cancelBtn: '取消',
  errNameRequired: '特征名称不能为空。',
  errTypeRequired: '特征类型不能为空。',
  errRangeInvalid: (seqLen, circular) =>
    circular
      ? `坐标必须为 1 到 ${seqLen} 之间的整数。`
      : `坐标必须为 1 到 ${seqLen} 之间的整数，且起始位置不能大于结束位置。`,
  readOnlyEditNotice: '当前文档为只读状态，无法保存修改。',
  saveFailedNotice: '无法将特征修改写入当前文件。',
  dblClickEditHint: '双击编辑',
  editSeqBtn: '编辑序列',
  editSeqTitle: '插入、替换或删除 DNA 碱基序列',
  undoTitle: '撤销 (⌘Z)',
  redoTitle: '重做 (⇧⌘Z)',
  ctxEditSequence: '编辑 / 替换选中序列…',
  ctxInsertSequenceHere: '在此处插入序列…',
  ctxReverseComplementSelection: '反向互补选中序列',
  ctxDeleteSelection: '删除选中序列',
  fieldSequenceTopStrand: "DNA 序列（5'→3' 正义链）",
  btnRevComp: '反向互补',
  seqModifiedDelta: (delta) => (delta > 0 ? `+${delta} bp` : delta < 0 ? `${delta} bp` : '已修改'),
  seqAutoEndHint: (start1, end1) => `保存后起止坐标将自动更新为 ${start1}..${end1}。`,
  seqModalTitle: '编辑序列',
  seqModeReplace: '替换 / 编辑范围',
  seqModeInsert: '在位置插入',
  fieldInsertPosition: '插入位置（碱基后）',
  insertPositionHint: '0 = 第 1 位之前',
  fieldDnaBases: "DNA 碱基序列（5'→3'）",
  dnaInputPlaceholder: '输入 A/T/G/C/N 碱基或粘贴 FASTA 序列…',
  btnClearDelete: '清空（删除）',
  btnApplySeq: '应用修改',
  btnDeleteRange: (count) => `删除 ${count} bp`,
  seqPreviewReplace: (oldLen, newLen, delta, totalLen, gcPercent) => {
    const sign = delta > 0 ? `+${delta}` : `${delta}`
    const gc = gcPercent != null ? ` · GC ${gcPercent.toFixed(1)}%` : ''
    return `替换 ${oldLen} bp → ${newLen} bp (${sign} bp) · 总长 ${totalLen} bp${gc}`
  },
  seqPreviewDelete: (delLen, totalLen) => `删除 ${delLen} bp · 总长 ${totalLen} bp`,
  seqPreviewInsert: (insLen, totalLen, gcPercent) => {
    const gc = gcPercent != null ? ` · GC ${gcPercent.toFixed(1)}%` : ''
    return `插入 +${insLen} bp · 总长 ${totalLen} bp${gc}`
  },
  seqImpactAdjusted: (count) => `同步调整 ${count} 个注释`,
  seqImpactDeleted: (deletedCount, adjustedCount) =>
    adjustedCount > 0
      ? `将删除 ${deletedCount} 个注释 · 调整 ${adjustedCount} 个注释`
      : `将删除 ${deletedCount} 个注释`,
  errInvalidDnaChars: (chars) => `包含不支持的字符：${chars}（允许 IUPAC 碱基 A/T/G/C/U/R/Y/S/W/K/M/B/D/H/V/N）`,
  errEmptyInsert: '请输入至少一个 DNA 碱基。',
  errDeleteEntireSequence: '不能删除整条序列。',
  errPositionInvalid: (seqLen) => `插入位置必须为 0 到 ${seqLen} 之间的整数。`,
  toastInserted: (count) => `已插入 ${count} bp`,
  toastReplaced: (oldLen, newLen) => `已替换 ${oldLen} bp → ${newLen} bp`,
  toastDeleted: (count) => `已删除 ${count} bp`,
  toastRevComp: (count) => `已反向互补 ${count} bp`,
  toastFeatureSaved: '已保存特征修改',
  toastUndone: '已撤销',
  toastRedone: '已重做',
  toastClipboardNoDna: '剪贴板中没有有效的 DNA 碱基',
  toastCannotDeleteAll: '不能删除整条序列',
  layersBtn: '图层',
  layersTitle: '切换序列与图谱图层',
  layerCutsites: '单一酶切位点',
  layerTranslations: 'CDS 翻译',
  layerOrfs: '开放阅读框 (ORF)',
  layerPrimers: '引物',
  featuresBtn: '注释',
  featuresHiddenBadge: (count) => `隐 ${count}`,
  featuresSearchPlaceholder: '按名称、类型或备注筛选…',
  hideFullLengthSource: '隐藏全长 source 注释',
  showAllFeatures: '全部显示',
  noMatchingFeatures: '没有匹配的注释',
  featureShowAction: '显示此注释',
  featureHideAction: '隐藏此注释',
  featureInspectAction: '查看详情',
  featureTypeAll: '全部',
  inspectorTitle: '注释详情',
  inspectorCoordinates: '坐标范围',
  inspectorLength: '长度',
  inspectorDirection: '方向',
  inspectorGc: 'GC 含量',
  inspectorTm: '估算 Tm',
  inspectorQualifiers: '限定词 / 备注',
  inspectorNoQualifiers: '该注释无附加限定词信息。',
  inspectorProteinSeq: '蛋白翻译序列',
  inspectorProteinAnnotated: '文件注释',
  inspectorProteinComputed: '实时翻译',
  copyDna: '复制 DNA',
  copyRevComp: '复制反向互补',
  copyProtein: '复制蛋白',
  copiedFeedback: '已复制',
  closeLabel: '关闭',
  cutsiteTypeLabel: '酶切位点',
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
