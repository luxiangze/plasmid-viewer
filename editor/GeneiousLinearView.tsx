import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { withEditorInteractions } from '@teselagen/ove'
import {
  buildLinearArrowPath,
  classifyWheelGesture,
  computeLinearZoomTicks,
  estimateTextWidth,
  formatBpNumber,
  getComplementBase,
  getDnaBaseColor,
  getRangeSpan,
  packLinearLanes,
  type LinearAnnotationItem,
} from './mapGeometry'
import {
  formatFeatureDirection,
  getFeatureVisualStyle,
  normalizeAnnotationList,
  type FeatureLike,
} from './palette'
import { getMessages } from './i18n'
import type { CutsiteLike, GeneiousMapProps } from './GeneiousCircularView'

const MARGIN_X = 48
const BASE_RAIL_Y = 54
const CUTSITE_RAIL_Y = 74
const LANE_HEIGHT = 18
const LANE_GAP = 6

function GeneiousLinearViewInner(props: GeneiousMapProps) {
  const {
    sequenceData = {},
    selectionLayer = { start: -1, end: -1 },
    caretPosition = -1,
    searchLayers = [],
    filteredCutsites,
    annotationVisibility,
    selectionLayerUpdate,
    featureClicked,
    featureRightClicked,
    featureDoubleClicked,
    primerClicked,
    primerRightClicked,
    backgroundRightClicked,
    selectionLayerRightClicked,
    editorClicked,
  } = props

  const m = getMessages()
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  const [viewport, setViewport] = useState({ w: 720, h: 700 })
  const [zoom, setZoom] = useState(1)
  const [centerBp, setCenterBp] = useState(0)
  const [hoveredItem, setHoveredItem] = useState<LinearAnnotationItem<FeatureLike> | null>(null)
  const [hoveredCutsite, setHoveredCutsite] = useState<CutsiteLike | null>(null)

  const dragStateRef = useRef<{
    active: boolean
    startX: number
    startCenterBp: number
    moved: boolean
  }>({ active: false, startX: 0, startCenterBp: 0, moved: false })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 40 && rect.height > 40) {
        setViewport({ w: rect.width, h: rect.height })
      }
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const seqStr = sequenceData.sequence || ''
  const seqLen = sequenceData.size || seqStr.length || 0
  const seqName = sequenceData.name || m.untitledLinearSequence

  const svgWidth = Math.max(420, Math.round(viewport.w))
  const railWidth = svgWidth - MARGIN_X * 2

  const maxZoom = useMemo(
    () => Math.max(4, Number(((Math.max(seqLen, 1) * 15) / Math.max(railWidth, 1)).toFixed(2))),
    [seqLen, railWidth],
  )
  const baseZoom = useMemo(
    () =>
      Math.min(
        maxZoom,
        Math.max(1.2, Number(((Math.max(seqLen, 1) * 11.5) / Math.max(railWidth, 1)).toFixed(2))),
      ),
    [seqLen, railWidth, maxZoom],
  )

  useEffect(() => {
    setCenterBp(seqLen * 0.5)
    setZoom(1)
  }, [seqLen])

  const hasSelection =
    selectionLayer.start > -1 &&
    selectionLayer.end > -1 &&
    getRangeSpan(selectionLayer.start, selectionLayer.end, seqLen, false) > 0

  const clampCenterBp = useCallback(
    (candidate: number, z: number) => {
      if (z <= 1.01 || seqLen <= 0) return seqLen * 0.5
      const visibleSpan = seqLen / z
      const half = visibleSpan * 0.5
      return Math.max(half, Math.min(seqLen - half, candidate))
    },
    [seqLen],
  )

  const applyZoom = useCallback(
    (nextZoomOrUpdater: number | ((prev: number) => number)) => {
      setZoom((prevZoom) => {
        const nextZoomRaw =
          typeof nextZoomOrUpdater === 'function' ? nextZoomOrUpdater(prevZoom) : nextZoomOrUpdater
        const clamped = nextZoomRaw <= 1.03 ? 1 : Math.min(maxZoom, Number(nextZoomRaw.toFixed(3)))
        if (prevZoom <= 1.01 && clamped > 1.01 && seqLen > 0) {
          let target = seqLen * 0.5
          if (hasSelection) {
            target = (selectionLayer.start + selectionLayer.end + 1) * 0.5
          } else if (caretPosition > -1) {
            target = caretPosition + 0.5
          }
          setCenterBp(clampCenterBp(target, clamped))
        } else {
          setCenterBp((prevCenter) => clampCenterBp(prevCenter, clamped))
        }
        return clamped
      })
    },
    [maxZoom, seqLen, hasSelection, selectionLayer.start, selectionLayer.end, caretPosition, clampCenterBp],
  )

  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const currentZoom = zoomRef.current
      const currentlyZoomed = currentZoom > 1.01
      const gesture = classifyWheelGesture({
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        isZoomed: currentlyZoomed,
      })

      if (currentlyZoomed && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault()
      }

      if (gesture.kind === 'none') return
      e.preventDefault()

      if (gesture.kind === 'pan') {
        const currentPxPerBp = (railWidth * currentZoom) / Math.max(seqLen, 1)
        const deltaBp = gesture.deltaPx / Math.max(currentPxPerBp, 0.05)
        setCenterBp((prev) => clampCenterBp(prev + deltaBp, currentZoom))
        return
      }

      applyZoom((prev) => prev * gesture.factor)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [applyZoom, clampCenterBp, railWidth, seqLen])

  const isZoomed = zoom > 1.01
  const visibleSpan = isZoomed ? seqLen / zoom : Math.max(seqLen, 1)
  const startBp = isZoomed ? Math.max(0, centerBp - visibleSpan * 0.5) : 0
  const endBp = isZoomed ? Math.min(seqLen, startBp + visibleSpan) : seqLen
  const pxPerBp = railWidth / Math.max(endBp - startBp, 1)
  const showBases = pxPerBp >= 7.5 && Boolean(seqStr)
  const showBaseRibbon = !showBases && pxPerBp >= 2.8 && Boolean(seqStr)

  const showPrimers = annotationVisibility?.primers !== false
  const showCutsites = Boolean(annotationVisibility?.cutsites)

  const { features, primerSet } = useMemo(() => {
    const base = normalizeAnnotationList(sequenceData.features)
    const pSet = new Set<FeatureLike>()
    if (!showPrimers) return { features: base, primerSet: pSet }
    const primers = normalizeAnnotationList(sequenceData.primers).map((p) => {
      const wrapped: FeatureLike = {
        ...p,
        type: p.type || 'primer',
        color: p.color || '#6366F1',
      }
      pSet.add(wrapped)
      return wrapped
    })
    return {
      features: primers.length ? [...base, ...primers] : base,
      primerSet: pSet,
    }
  }, [sequenceData.features, sequenceData.primers, showPrimers])

  const visibleCutsites = useMemo(() => {
    if (!showCutsites || !filteredCutsites?.cutsitesArray?.length || seqLen <= 0) return []
    const inRange = filteredCutsites.cutsitesArray
      .map((cut) => {
        const bp = cut.topSnipPosition ?? cut.start
        return { cut, bp }
      })
      .filter((entry) => entry.bp >= startBp && entry.bp <= endBp)
      .sort((a, b) => a.bp - b.bp)

    const minGapPx = 48
    let lastLabelX = -Infinity
    return inRange.map((entry) => {
      const x = MARGIN_X + ((entry.bp - startBp) / Math.max(endBp - startBp, 1)) * railWidth
      const showLabel = x - lastLabelX >= minGapPx
      if (showLabel) lastLabelX = x
      return { ...entry, x, showLabel }
    })
  }, [showCutsites, filteredCutsites?.cutsitesArray, seqLen, startBp, endBp, railWidth])

  const railY = visibleCutsites.length > 0 ? CUTSITE_RAIL_Y : BASE_RAIL_Y
  const lane0Y = showBases ? railY + 42 : showBaseRibbon ? railY + 24 : railY + 14

  const packed = useMemo(() => packLinearLanes(features, seqLen), [features, seqLen])
  const visibleFeatures = useMemo(
    () => packed.filter((item) => item.end + 1 > startBp && item.start < endBp),
    [packed, startBp, endBp],
  )

  const ticks = useMemo(
    () => computeLinearZoomTicks(seqLen, startBp, endBp),
    [seqLen, startBp, endBp],
  )

  const maxLane = visibleFeatures.reduce((m, item) => Math.max(m, item.lane), 0)
  const featuresBottomY = lane0Y + (maxLane + 1) * (LANE_HEIGHT + LANE_GAP)

  const bpToX = useCallback(
    (bp: number) => MARGIN_X + ((bp - startBp) / Math.max(endBp - startBp, 1)) * railWidth,
    [startBp, endBp, railWidth],
  )

  const callouts = useMemo(() => {
    const list: Array<{
      item: LinearAnnotationItem<FeatureLike>
      anchorX: number
      anchorY: number
      labelY: number
      row: number
      width: number
    }> = []

    for (const item of visibleFeatures) {
      const cStart = Math.max(item.start, startBp)
      const cEnd = Math.min(item.end + 1, endBp)
      const x1 = bpToX(cStart)
      const x2 = bpToX(cEnd)
      const pxWidth = Math.max(x2 - x1, 4)
      const textWidth = estimateTextWidth(item.name, 11.5)
      if (pxWidth - 14 >= textWidth) continue

      list.push({
        item,
        anchorX: (x1 + Math.max(x2, x1 + 4)) * 0.5,
        anchorY: lane0Y + item.lane * (LANE_HEIGHT + LANE_GAP) + LANE_HEIGHT,
        labelY: 0,
        row: 0,
        width: textWidth,
      })
    }

    list.sort((a, b) => a.anchorX - b.anchorX)
    const rowEnds: number[] = []
    for (const c of list) {
      const left = c.anchorX - c.width * 0.5 - 8
      const right = c.anchorX + c.width * 0.5 + 8
      let placed = -1
      for (let r = 0; r < rowEnds.length; r++) {
        if (left >= rowEnds[r]) {
          placed = r
          break
        }
      }
      if (placed === -1) {
        placed = rowEnds.length
        rowEnds.push(-Infinity)
      }
      c.row = placed
      c.labelY = featuresBottomY + 20 + placed * 20
      rowEnds[placed] = right
    }

    return {
      items: list,
      bottomY: list.length ? Math.max(...list.map((c) => c.labelY)) + 24 : featuresBottomY + 20,
    }
  }, [visibleFeatures, startBp, endBp, bpToX, lane0Y, featuresBottomY])

  const visibleBaseIndices = useMemo(() => {
    if (!showBases && !showBaseRibbon) return []
    const first = Math.max(0, Math.floor(startBp))
    const last = Math.min(seqLen - 1, Math.ceil(endBp) - 1)
    const indices: number[] = []
    for (let i = first; i <= last; i++) indices.push(i)
    return indices
  }, [showBases, showBaseRibbon, startBp, endBp, seqLen])

  const viewBoxHeight = Math.max(200, callouts.bottomY)

  const clientPointToBp = (clientX: number): number => {
    const svg = svgRef.current
    if (!svg || seqLen <= 0) return 0
    const ctm = svg.getScreenCTM()
    if (!ctm) return 0
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = 0
    const local = pt.matrixTransform(ctm.inverse())
    const frac = Math.max(0, Math.min(1, (local.x - MARGIN_X) / Math.max(railWidth, 1)))
    const bp = Math.floor(startBp + frac * (endBp - startBp))
    return Math.max(0, Math.min(seqLen - 1, bp))
  }

  const handleBackgroundClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragStateRef.current.moved) return
    const target = e.target as Element | null
    if (target?.closest('[data-annotation="true"]')) return
    editorClicked?.({ nearestCaretPos: clientPointToBp(e.clientX), shiftHeld: e.shiftKey, event: e })
  }

  const handleBackgroundContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    const target = e.target as Element | null
    if (target?.closest('[data-annotation="true"]')) return
    e.preventDefault()
    if (hasSelection && selectionLayerRightClicked) {
      selectionLayerRightClicked({ event: e, annotation: selectionLayer })
      return
    }
    backgroundRightClicked?.({
      nearestCaretPos: clientPointToBp(e.clientX),
      shiftHeld: e.shiftKey,
      event: e,
    })
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isZoomed || e.button !== 0) return
    const target = e.target as Element | null
    if (target?.closest('[data-annotation="true"]')) return
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startCenterBp: centerBp,
      moved: false,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = dragStateRef.current
    if (!st.active) return
    const dx = e.clientX - st.startX
    if (Math.abs(dx) > 3) st.moved = true
    const deltaBp = -dx / Math.max(pxPerBp, 0.05)
    setCenterBp(clampCenterBp(st.startCenterBp + deltaBp, zoom))
  }

  const handlePointerUp = () => {
    dragStateRef.current.active = false
    window.setTimeout(() => {
      dragStateRef.current.moved = false
    }, 0)
  }

  const isSelected = (item: LinearAnnotationItem<FeatureLike>) =>
    hasSelection && item.start === selectionLayer.start && item.end === selectionLayer.end

  const hoveredStyle = hoveredItem ? getFeatureVisualStyle(hoveredItem.feature) : null
  const sliderValue =
    zoom <= 1 ? 0 : Math.min(100, Math.round((Math.log(zoom) / Math.log(maxZoom)) * 100))

  return (
    <div ref={containerRef} className={`gp-map-root gp-linear-root ${isZoomed ? 'is-pannable' : ''}`}>
      <div className="gp-linear-caption">
        <span className="gp-linear-title">{seqName}</span>
        <span className="gp-linear-bp">{m.linearBpSummary(formatBpNumber(seqLen))}</span>
      </div>

      <svg
        ref={svgRef}
        className="gp-map-svg"
        viewBox={`0 0 ${svgWidth} ${viewBoxHeight}`}
        preserveAspectRatio="xMidYMid meet"
        onClick={handleBackgroundClick}
        onContextMenu={handleBackgroundContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        {/* Selection band */}
        {hasSelection &&
          selectionLayer.end + 1 > startBp &&
          selectionLayer.start < endBp &&
          (() => {
            const sx1 = bpToX(Math.max(selectionLayer.start, startBp))
            const sx2 = bpToX(Math.min(selectionLayer.end + 1, endBp))
            return (
              <rect
                x={sx1}
                y={railY - 10}
                width={Math.max(sx2 - sx1, 3)}
                height={featuresBottomY - railY + 14}
                fill="rgba(37, 99, 235, 0.12)"
                stroke="#2563EB"
                strokeWidth={1}
                strokeDasharray="3 2"
                pointerEvents="none"
              />
            )
          })()}

        {/* Search highlights */}
        {searchLayers.map((match, idx) => {
          if (match.end + 1 <= startBp || match.start >= endBp) return null
          const mx1 = bpToX(Math.max(match.start, startBp))
          const mx2 = bpToX(Math.min(match.end + 1, endBp))
          return (
            <rect
              key={`lsearch-${match.id ?? idx}`}
              x={mx1}
              y={railY - 4}
              width={Math.max(mx2 - mx1, 3)}
              height={8}
              fill="rgba(245, 158, 11, 0.55)"
              stroke="#D97706"
              strokeWidth={0.8}
              pointerEvents="none"
            />
          )
        })}

        {/* Backbone rail */}
        <line
          x1={MARGIN_X}
          y1={railY}
          x2={MARGIN_X + railWidth}
          y2={railY}
          stroke="#111827"
          strokeWidth={2.4}
          strokeLinecap="round"
        />

        {/* Ticks above rail */}
        <g pointerEvents="none">
          {ticks.map((tick) => {
            const x = bpToX(tick.bp - 0.5)
            const tickH = tick.isMajor ? (tick.isOrigin ? 7 : 5) : 3
            return (
              <g key={`ltick-${tick.bp}`}>
                <line
                  x1={x}
                  y1={railY}
                  x2={x}
                  y2={railY - tickH}
                  stroke={tick.isOrigin ? '#111827' : tick.isMajor ? '#475569' : '#94A3B8'}
                  strokeWidth={tick.isOrigin ? 1.3 : tick.isMajor ? 0.9 : 0.75}
                />
                {tick.isMajor && (
                  <text
                    x={x}
                    y={railY - 12}
                    textAnchor="middle"
                    className={tick.isOrigin ? 'gp-tick-label is-origin' : 'gp-tick-label'}
                  >
                    {tick.label}
                  </text>
                )}
              </g>
            )
          })}
        </g>

        {/* Restriction cut sites above ticks */}
        {visibleCutsites.length > 0 && (
          <g className="gp-cutsites">
            {visibleCutsites.map((entry) => {
              const active = hoveredCutsite?.id === entry.cut.id
              return (
                <g
                  key={`lcut-${entry.cut.id}`}
                  data-annotation="true"
                  className={`gp-cutsite-group ${active ? 'is-hovered' : ''}`}
                  onMouseEnter={() => setHoveredCutsite(entry.cut)}
                  onMouseLeave={() =>
                    setHoveredCutsite((curr) => (curr?.id === entry.cut.id ? null : curr))
                  }
                  onClick={(e) => {
                    e.stopPropagation()
                    selectionLayerUpdate?.({ start: entry.cut.start, end: entry.cut.end })
                  }}
                >
                  <line
                    x1={entry.x}
                    y1={railY}
                    x2={entry.x}
                    y2={railY - (entry.showLabel ? 21 : 9)}
                    stroke={active ? '#0D9488' : '#0F766E'}
                    strokeWidth={active ? 1.5 : 0.95}
                    strokeOpacity={entry.showLabel || active ? 0.95 : 0.55}
                  />
                  {entry.showLabel && (
                    <text
                      x={entry.x}
                      y={railY - 29}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="gp-cutsite-label"
                    >
                      {entry.cut.name}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )}

        {/* Intermediate zoom ribbon */}
        {showBaseRibbon && (
          <g pointerEvents="none">
            {visibleBaseIndices.map((bpIdx) => {
              const x = bpToX(bpIdx + 0.5)
              return (
                <line
                  key={`lbr-${bpIdx}`}
                  x1={x}
                  y1={railY + 4}
                  x2={x}
                  y2={railY + 15}
                  stroke={getDnaBaseColor(seqStr[bpIdx] || '')}
                  strokeWidth={Math.max(1.2, Math.min(pxPerBp * 0.75, 4))}
                />
              )
            })}
          </g>
        )}

        {/* Base-pair double strand */}
        {showBases && (
          <g pointerEvents="none">
            <text x={MARGIN_X - 10} y={railY + 14} textAnchor="end" fontSize={9.5} className="gp-strand-tag">
              5&apos;
            </text>
            <text x={MARGIN_X - 10} y={railY + 28} textAnchor="end" fontSize={9.5} className="gp-strand-tag">
              3&apos;
            </text>
            {visibleBaseIndices.map((bpIdx) => {
              const x = bpToX(bpIdx + 0.5)
              const base = seqStr[bpIdx] || ''
              const fontSize = Math.min(12, Math.max(9, pxPerBp * 0.8))
              return (
                <g key={`lbase-${bpIdx}`}>
                  <text
                    x={x}
                    y={railY + 14}
                    fontSize={fontSize}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="gp-dna-base-fwd"
                  >
                    {base}
                  </text>
                  <text
                    x={x}
                    y={railY + 28}
                    fontSize={fontSize}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="gp-dna-base-rev"
                  >
                    {getComplementBase(base)}
                  </text>
                </g>
              )
            })}
          </g>
        )}

        {/* Caret */}
        {!hasSelection &&
          caretPosition > -1 &&
          caretPosition >= startBp &&
          caretPosition <= endBp &&
          (() => {
            const cx = bpToX(caretPosition + 0.5)
            return (
              <line
                x1={cx}
                y1={railY - 9}
                x2={cx}
                y2={featuresBottomY + 4}
                stroke="#2563EB"
                strokeWidth={1.5}
                pointerEvents="none"
              />
            )
          })()}

        {/* Linear features */}
        <g>
          {visibleFeatures.map((item) => {
            const style = getFeatureVisualStyle(item.feature)
            const isPrimer = primerSet.has(item.feature)
            const clipStart = item.start < startBp
            const clipEnd = item.end + 1 > endBp
            const x1 = bpToX(Math.max(item.start, startBp))
            const x2 = bpToX(Math.min(item.end + 1, endBp))
            const pxWidth = Math.max(x2 - x1, 4)
            const y = lane0Y + item.lane * (LANE_HEIGHT + LANE_GAP)
            const hovered = hoveredItem?.id === item.id
            const selected = isSelected(item)
            const fitsInside = pxWidth - 14 >= estimateTextWidth(item.name, 11.5)
            const pathD = buildLinearArrowPath({
              x1,
              x2: x1 + pxWidth,
              y,
              height: LANE_HEIGHT,
              direction: item.direction,
              clipStart,
              clipEnd,
            })

            return (
              <g
                key={item.id}
                data-annotation="true"
                className={`gp-feature-group ${hovered ? 'is-hovered' : ''} ${selected ? 'is-selected' : ''}`}
                onMouseEnter={() => setHoveredItem(item)}
                onMouseLeave={() => setHoveredItem((curr) => (curr?.id === item.id ? null : curr))}
                onClick={(e) => {
                  e.stopPropagation()
                  const handler = isPrimer ? (primerClicked ?? featureClicked) : featureClicked
                  handler?.({ event: e, annotation: item.feature })
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  const handler = isPrimer
                    ? (primerRightClicked ?? featureRightClicked)
                    : featureRightClicked
                  handler?.({ event: e, annotation: item.feature })
                }}
                onDoubleClick={(e) => {
                  if (isPrimer) return
                  e.preventDefault()
                  e.stopPropagation()
                  featureDoubleClicked?.({ event: e, annotation: item.feature })
                }}
              >
                <path
                  d={pathD}
                  fill={style.fill}
                  stroke={selected ? '#2563EB' : hovered ? '#111827' : style.stroke}
                  strokeWidth={selected ? 1.85 : hovered ? 1.45 : 0.95}
                  strokeDasharray={isPrimer && !selected ? '3 1.5' : undefined}
                  strokeLinejoin="round"
                />
                {fitsInside && (
                  <text
                    x={x1 + pxWidth * 0.5}
                    y={y + LANE_HEIGHT * 0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={style.internalText}
                    className="gp-internal-label"
                    pointerEvents="none"
                  >
                    {item.name}
                  </text>
                )}
              </g>
            )
          })}
        </g>

        {/* Callouts below */}
        <g>
          {callouts.items.map((c) => {
            const style = getFeatureVisualStyle(c.item.feature)
            const isPrimer = primerSet.has(c.item.feature)
            const hovered = hoveredItem?.id === c.item.id
            const selected = isSelected(c.item)
            return (
              <g
                key={`lcallout-${c.item.id}`}
                data-annotation="true"
                className={`gp-callout-group ${hovered ? 'is-hovered' : ''} ${selected ? 'is-selected' : ''}`}
                onMouseEnter={() => setHoveredItem(c.item)}
                onMouseLeave={() => setHoveredItem((curr) => (curr?.id === c.item.id ? null : curr))}
                onClick={(e) => {
                  e.stopPropagation()
                  const handler = isPrimer ? (primerClicked ?? featureClicked) : featureClicked
                  handler?.({ event: e, annotation: c.item.feature })
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  const handler = isPrimer
                    ? (primerRightClicked ?? featureRightClicked)
                    : featureRightClicked
                  handler?.({ event: e, annotation: c.item.feature })
                }}
                onDoubleClick={(e) => {
                  if (isPrimer) return
                  e.preventDefault()
                  e.stopPropagation()
                  featureDoubleClicked?.({ event: e, annotation: c.item.feature })
                }}
              >
                <line
                  x1={c.anchorX}
                  y1={c.anchorY}
                  x2={c.anchorX}
                  y2={c.labelY - 7}
                  stroke={selected ? '#2563EB' : style.calloutText}
                  strokeWidth={hovered || selected ? 1.3 : 0.85}
                  strokeOpacity={hovered || selected ? 1 : 0.72}
                />
                <text
                  x={c.anchorX}
                  y={c.labelY}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={selected ? '#1D4ED8' : style.calloutText}
                  className="gp-callout-label"
                >
                  {c.item.name}
                </text>
              </g>
            )
          })}
        </g>
      </svg>

      {hoveredItem && hoveredStyle && (
        <div className="gp-map-tooltip" role="status" aria-live="polite">
          <span
            className="gp-tooltip-swatch"
            style={{ backgroundColor: hoveredStyle.fill, borderColor: hoveredStyle.stroke }}
          />
          <div className="gp-tooltip-body">
            <div className="gp-tooltip-head">
              <strong className="gp-tooltip-name">{hoveredItem.name}</strong>
              {hoveredItem.feature.type && (
                <span className="gp-tooltip-type">{hoveredItem.feature.type}</span>
              )}
            </div>
            <div className="gp-tooltip-meta">
              <span>{`${formatBpNumber(hoveredItem.start + 1)}..${formatBpNumber(hoveredItem.end + 1)}`}</span>
              <span>{`${formatBpNumber(hoveredItem.span)} bp`}</span>
              <span>{formatFeatureDirection(hoveredItem.feature)}</span>
            </div>
            {!primerSet.has(hoveredItem.feature) && (
              <div className="gp-tooltip-hint">{m.dblClickEditHint}</div>
            )}
          </div>
        </div>
      )}

      {!hoveredItem && hoveredCutsite && (
        <div className="gp-map-tooltip" role="status" aria-live="polite">
          <span
            className="gp-tooltip-swatch"
            style={{ backgroundColor: '#CCFBF1', borderColor: '#0F766E' }}
          />
          <div className="gp-tooltip-body">
            <div className="gp-tooltip-head">
              <strong className="gp-tooltip-name">{hoveredCutsite.name}</strong>
              <span className="gp-tooltip-type">{m.cutsiteTypeLabel}</span>
            </div>
            <div className="gp-tooltip-meta">
              {hoveredCutsite.restrictionEnzyme?.site && (
                <span>{hoveredCutsite.restrictionEnzyme.site.toUpperCase()}</span>
              )}
              <span>{`${formatBpNumber(hoveredCutsite.start + 1)}..${formatBpNumber(hoveredCutsite.end + 1)}`}</span>
              {hoveredCutsite.topSnipPosition != null && (
                <span>{`cut @ ${formatBpNumber(hoveredCutsite.topSnipPosition + 1)} bp`}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Linear minimap when zoomed */}
      {zoom > 1.3 && seqLen > 0 && (
        <div className="gp-minimap gp-linear-minimap">
          <div className="gp-linear-minimap-track">
            <div
              className="gp-linear-minimap-thumb"
              style={{
                left: `${(startBp / seqLen) * 100}%`,
                width: `${Math.max(6, ((endBp - startBp) / seqLen) * 100)}%`,
              }}
            />
          </div>
          <span className="gp-minimap-range">
            {`${formatBpNumber(Math.floor(startBp) + 1)}..${formatBpNumber(Math.ceil(endBp))}`}
          </span>
        </div>
      )}

      {/* Bottom-right zoom controls */}
      <div className="gp-map-controls" aria-label={m.linearControlsAria}>
        <button type="button" title={m.zoomOut} onClick={() => applyZoom(zoom / 1.35)}>
          −
        </button>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={sliderValue}
          aria-label={m.zoomSliderAria}
          className="gp-zoom-slider"
          onChange={(e) => {
            const v = Number(e.target.value)
            applyZoom(v <= 0 ? 1 : Math.pow(maxZoom, v / 100))
          }}
        />
        <button type="button" title={m.zoomIn} onClick={() => applyZoom(zoom * 1.35)}>
          +
        </button>
        <span className="gp-zoom-readout">
          {showBases
            ? `${Math.max(1, Math.round(endBp - startBp))} bp`
            : zoom >= 10
              ? `${zoom.toFixed(0)}×`
              : `${Math.round(zoom * 100)}%`}
        </span>
        <span className="gp-ctrl-sep" />
        <button
          type="button"
          className={`gp-base-btn ${showBases ? 'is-active' : ''}`}
          title={showBases ? m.toggleOverviewLinearTitle : m.toggleBaseLevelTitle}
          onClick={() => applyZoom(showBases ? 1 : baseZoom)}
        >
          {showBases ? m.btnOverview : m.btnBases}
        </button>
        {isZoomed && (
          <>
            <span className="gp-ctrl-sep" />
            <button
              type="button"
              className="gp-reset-btn"
              title={m.resetViewTitle}
              onClick={() => applyZoom(1)}
            >
              {m.btnReset}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export const GeneiousLinearView = withEditorInteractions(GeneiousLinearViewInner)
