import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { withEditorInteractions } from '@teselagen/ove'
import {
  angleToBp,
  bpToAngle,
  buildCircularArcPath,
  buildCircularArrowPath,
  buildCircularStrokeArcPath,
  buildInternalTextArcPath,
  classifyWheelGesture,
  clipAngleRangeToWindow,
  computeTicks,
  computeZoomedCircularTicks,
  estimateTextWidth,
  formatBpNumber,
  getDnaBaseColor,
  getRangeSpan,
  getVisibleCircularBases,
  layoutCircularCallouts,
  normalizeAngle,
  packCircularLanes,
  polarToXY,
  signedAngle,
  type NormalizedAnnotation,
} from './mapGeometry'
import {
  formatFeatureDirection,
  getFeatureVisualStyle,
  normalizeAnnotationList,
  type FeatureLike,
} from './palette'
import { getMessages } from './i18n'

export interface CutsiteLike {
  id: string
  name: string
  start: number
  end: number
  topSnipPosition?: number | null
  restrictionEnzyme?: { name?: string; site?: string; color?: string }
}

export interface GeneiousMapProps {
  sequenceData?: {
    name?: string
    sequence?: string
    size?: number
    circular?: boolean
    features?: FeatureLike[] | Record<string, FeatureLike>
    primers?: FeatureLike[] | Record<string, FeatureLike>
  }
  selectionLayer?: { start: number; end: number }
  caretPosition?: number
  searchLayers?: Array<{ start: number; end: number; id?: string }>
  filteredCutsites?: { cutsitesArray?: CutsiteLike[] }
  annotationVisibility?: {
    features?: boolean
    cutsites?: boolean
    orfs?: boolean
    translations?: boolean
    primers?: boolean
  }
  selectionLayerUpdate?: (layer: { start: number; end: number }) => void
  width?: number
  height?: number
  featureClicked?: (payload: { event: React.MouseEvent; annotation: FeatureLike }) => void
  featureRightClicked?: (payload: { event: React.MouseEvent; annotation: FeatureLike }) => void
  featureDoubleClicked?: (payload: { event: React.MouseEvent; annotation: FeatureLike }) => void
  primerClicked?: (payload: { event: React.MouseEvent; annotation: FeatureLike }) => void
  primerRightClicked?: (payload: { event: React.MouseEvent; annotation: FeatureLike }) => void
  backgroundRightClicked?: (payload: {
    nearestCaretPos: number
    shiftHeld: boolean
    event: React.MouseEvent
  }) => void
  selectionLayerRightClicked?: (payload: {
    event: React.MouseEvent
    annotation: { start: number; end: number }
  }) => void
  editorClicked?: (payload: {
    nearestCaretPos: number
    shiftHeld: boolean
    event: React.MouseEvent
  }) => void
}

function wrapPlasmidTitle(name: string): string[] {
  const clean = name.trim() || getMessages().untitledPlasmid
  if (clean.length <= 20) return [clean]
  const splitChars = [' ', '_', '-']
  const mid = Math.floor(clean.length / 2)
  let bestIdx = -1
  let bestDist = Infinity
  for (let i = 3; i < clean.length - 3; i++) {
    if (splitChars.includes(clean[i])) {
      const dist = Math.abs(i - mid)
      if (dist < bestDist) {
        bestDist = dist
        bestIdx = i
      }
    }
  }
  if (bestIdx !== -1 && bestDist <= 9) {
    const first = clean.slice(0, bestIdx + (clean[bestIdx] === ' ' ? 0 : 1)).trim()
    const second = clean.slice(bestIdx + 1).trim()
    if (first && second) {
      return [first, second.length > 20 ? `${second.slice(0, 19)}…` : second]
    }
  }
  return [clean.length > 20 ? `${clean.slice(0, 19)}…` : clean]
}

const R_BACKBONE = 166
const R_TICK_OUTER = R_BACKBONE + 5
const R_TICK_TEXT = R_BACKBONE + 17
const R_ELBOW = R_BACKBONE + 40
const R_LANE0_OUTER = R_BACKBONE - 9
const LANE_HEIGHT = 17
const LANE_GAP = 5

function GeneiousCircularViewInner(props: GeneiousMapProps) {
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
  const minimapRef = useRef<SVGSVGElement>(null)

  const [viewport, setViewport] = useState({ w: 700, h: 760 })
  const [zoom, setZoom] = useState(1)
  const [rotationDeg, setRotationDeg] = useState(0)
  const [hoveredItem, setHoveredItem] = useState<NormalizedAnnotation<FeatureLike> | null>(null)
  const [hoveredCutsite, setHoveredCutsite] = useState<CutsiteLike | null>(null)

  const dragStateRef = useRef<{
    active: boolean
    startX: number
    startRotationDeg: number
    moved: boolean
  }>({ active: false, startX: 0, startRotationDeg: 0, moved: false })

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
  const seqName = sequenceData.name || m.untitledPlasmid
  const rotationRad = (rotationDeg * Math.PI) / 180

  const maxZoom = useMemo(
    () => Math.max(6, Number(((Math.max(seqLen, 1) * 15) / (Math.PI * 2 * R_BACKBONE)).toFixed(2))),
    [seqLen],
  )
  const baseZoom = useMemo(
    () =>
      Math.min(
        maxZoom,
        Math.max(1.5, Number(((Math.max(seqLen, 1) * 11.5) / (Math.PI * 2 * R_BACKBONE)).toFixed(2))),
      ),
    [seqLen, maxZoom],
  )

  const selectionSpan = getRangeSpan(selectionLayer.start, selectionLayer.end, seqLen, true)
  const hasSelection = selectionLayer.start > -1 && selectionLayer.end > -1 && selectionSpan > 0

  const applyZoom = useCallback(
    (nextZoomOrUpdater: number | ((prev: number) => number)) => {
      setZoom((prevZoom) => {
        const nextZoomRaw =
          typeof nextZoomOrUpdater === 'function' ? nextZoomOrUpdater(prevZoom) : nextZoomOrUpdater
        const clamped = nextZoomRaw <= 1.03 ? 1 : Math.min(maxZoom, Number(nextZoomRaw.toFixed(3)))
        if (prevZoom <= 1.01 && clamped > 1.01 && Math.abs(rotationDeg) < 0.01 && seqLen > 0) {
          if (hasSelection) {
            const midBp = (selectionLayer.start + selectionSpan * 0.5) % seqLen
            setRotationDeg(-((midBp / seqLen) * 360))
          } else if (caretPosition > -1) {
            setRotationDeg(-(((caretPosition + 0.5) / seqLen) * 360))
          }
        }
        return clamped
      })
    },
    [maxZoom, rotationDeg, seqLen, hasSelection, selectionLayer.start, selectionSpan, caretPosition],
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
        const currentRadius = R_BACKBONE * currentZoom
        const deltaDeg = -(gesture.deltaPx / Math.max(currentRadius, 120)) * (180 / Math.PI)
        setRotationDeg((prev) => prev + deltaDeg)
        return
      }

      applyZoom((prev) => prev * gesture.factor)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [applyZoom])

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

  const allCutsites = useMemo(
    () => (showCutsites ? (filteredCutsites?.cutsitesArray ?? []) : []),
    [showCutsites, filteredCutsites?.cutsitesArray],
  )

  const packed = useMemo(
    () => packCircularLanes(features, seqLen, rotationRad),
    [features, seqLen, rotationRad],
  )

  const isZoomed = zoom > 1.01
  const zoomedRadius = R_BACKBONE * zoom
  const pxPerBp = (Math.PI * 2 * zoomedRadius) / Math.max(seqLen, 1)
  const showBases = isZoomed && pxPerBp >= 7.5 && Boolean(seqStr)
  const showBaseRibbon = isZoomed && !showBases && pxPerBp >= 2.8 && Boolean(seqStr)

  const visibleHalfAngle = useMemo(() => {
    if (!isZoomed) return Math.PI
    if (zoomedRadius <= viewport.w * 0.54) return Math.PI
    const halfSine = Math.min(1, (viewport.w * 0.54) / zoomedRadius)
    return Math.min(Math.PI, Math.asin(halfSine) + 42 / Math.max(zoomedRadius, 1))
  }, [isZoomed, zoomedRadius, viewport.w])

  // Overview layout (full circle at zoom = 1)
  const overviewLayout = useMemo(() => {
    if (isZoomed) return null
    const internalPaths = new Map<string, { d: string; flipped: boolean }>()
    const calloutCandidates: NormalizedAnnotation<FeatureLike>[] = []

    for (const item of packed) {
      const rOuter = R_LANE0_OUTER - item.lane * (LANE_HEIGHT + LANE_GAP)
      const rInner = Math.max(rOuter - LANE_HEIGHT, 24)
      const rMid = (rOuter + rInner) * 0.5
      if (rInner >= 34) {
        const arcText = buildInternalTextArcPath({
          rMid,
          bandHeight: LANE_HEIGHT,
          startAngle: item.startAngle,
          endAngle: item.endAngle,
          direction: item.direction,
          label: item.name,
          fontSize: 11.5,
        })
        if (arcText) {
          internalPaths.set(item.id, arcText)
          continue
        }
      }
      calloutCandidates.push(item)
    }

    const { callouts, viewBox } = layoutCircularCallouts({
      items: calloutCandidates,
      rLane0Outer: R_LANE0_OUTER,
      laneHeight: LANE_HEIGHT,
      laneGap: LANE_GAP,
      rBackbone: R_BACKBONE,
      rElbow: R_ELBOW,
      fontSize: 12,
    })

    return { internalPaths, callouts, viewBox }
  }, [isZoomed, packed])

  // Zoomed arc layout (constant screen-pixel dimensions)
  const zoomedLayout = useMemo(() => {
    if (!isZoomed) return null
    const r = zoomedRadius
    const featureLane0Outer = showBases ? r - 37 : showBaseRibbon ? r - 20 : r - 10
    const visibleSegments: Array<{
      key: string
      item: NormalizedAnnotation<FeatureLike>
      startAngle: number
      endAngle: number
      clipStart: boolean
      clipEnd: boolean
      rInner: number
      rOuter: number
      internalArc: { d: string; flipped: boolean } | null
    }> = []

    const zoomedCalloutsRaw: Array<{
      item: NormalizedAnnotation<FeatureLike>
      anchorX: number
      anchorY: number
      labelWidth: number
    }> = []

    for (const item of packed) {
      const rOuter = featureLane0Outer - item.lane * (LANE_HEIGHT + LANE_GAP)
      const rInner = Math.max(rOuter - LANE_HEIGHT, 24)
      const rMid = (rOuter + rInner) * 0.5
      const clips = clipAngleRangeToWindow(item.startAngle, item.endAngle, visibleHalfAngle)
      clips.forEach((seg, segIdx) => {
        const internalArc =
          rInner >= 26
            ? buildInternalTextArcPath({
                rMid,
                bandHeight: LANE_HEIGHT,
                startAngle: seg.clippedStart,
                endAngle: seg.clippedEnd,
                direction: item.direction,
                label: item.name,
                fontSize: 11.5,
                clipStart: seg.clippedStartEdge,
                clipEnd: seg.clippedEndEdge,
              })
            : null

        visibleSegments.push({
          key: `${item.id}-${segIdx}`,
          item,
          startAngle: seg.clippedStart,
          endAngle: seg.clippedEnd,
          clipStart: seg.clippedStartEdge,
          clipEnd: seg.clippedEndEdge,
          rInner,
          rOuter,
          internalArc,
        })

        // Show external callout above the arc if feature is visible and text does not fit inside
        if (!internalArc && (!seg.clippedStartEdge || !seg.clippedEndEdge)) {
          const midSegAngle = (seg.clippedStart + seg.clippedEnd) * 0.5
          if (Math.abs(midSegAngle) <= visibleHalfAngle * 0.94) {
            const pAnchor = polarToXY(rOuter, midSegAngle)
            zoomedCalloutsRaw.push({
              item,
              anchorX: pAnchor.x,
              anchorY: pAnchor.y,
              labelWidth: estimateTextWidth(item.name, 11.5),
            })
          }
        }
      })
    }

    // Horizontal row packing above the zoomed backbone ticks
    zoomedCalloutsRaw.sort((a, b) => a.anchorX - b.anchorX)
    const rowEnds: number[] = []
    const zoomedCallouts = zoomedCalloutsRaw.map((c) => {
      const left = c.anchorX - c.labelWidth * 0.5 - 8
      const right = c.anchorX + c.labelWidth * 0.5 + 8
      let row = -1
      for (let idx = 0; idx < rowEnds.length; idx++) {
        if (left >= rowEnds[idx]) {
          row = idx
          break
        }
      }
      if (row === -1) {
        row = rowEnds.length
        rowEnds.push(-Infinity)
      }
      rowEnds[row] = right
      const labelY = -r - 40 - row * 19
      return {
        ...c,
        labelX: c.anchorX,
        labelY,
      }
    })

    return {
      visibleSegments,
      zoomedCallouts,
      calloutTopExtra: rowEnds.length * 19,
    }
  }, [isZoomed, zoomedRadius, showBases, showBaseRibbon, packed, visibleHalfAngle])

  const overviewTicks = useMemo(
    () => (isZoomed ? [] : computeTicks(seqLen, true, rotationRad)),
    [isZoomed, seqLen, rotationRad],
  )

  const zoomedTicks = useMemo(
    () => (isZoomed ? computeZoomedCircularTicks(seqLen, rotationRad, visibleHalfAngle) : []),
    [isZoomed, seqLen, rotationRad, visibleHalfAngle],
  )

  const visibleBases = useMemo(() => {
    if (!showBases && !showBaseRibbon) return []
    return getVisibleCircularBases(seqStr, seqLen, rotationRad, visibleHalfAngle)
  }, [showBases, showBaseRibbon, seqStr, seqLen, rotationRad, visibleHalfAngle])

  const overviewCutsites = useMemo(() => {
    if (isZoomed || !showCutsites || !allCutsites.length || seqLen <= 0) return []
    const positioned = allCutsites
      .map((cut) => {
        const bp = cut.topSnipPosition ?? cut.start
        const angle = normalizeAngle(bpToAngle(bp, seqLen, rotationRad))
        return { cut, bp, angle }
      })
      .sort((a, b) => a.angle - b.angle)

    const minSepRad = 0.13
    const labeled: Array<{ cut: CutsiteLike; bp: number; angle: number; showLabel: boolean }> = []
    let lastLabelAngle = -Infinity
    let labelCount = 0
    for (const entry of positioned) {
      const wrapOk =
        labelCount === 0 ||
        (entry.angle - lastLabelAngle >= minSepRad &&
          Math.PI * 2 - entry.angle + positioned[0].angle >= minSepRad * 0.8)
      const showLabel = wrapOk && labelCount < 28
      if (showLabel) {
        lastLabelAngle = entry.angle
        labelCount++
      }
      labeled.push({ ...entry, showLabel })
    }
    return labeled.slice(0, 64)
  }, [isZoomed, showCutsites, allCutsites, seqLen, rotationRad])

  const zoomedCutsites = useMemo(() => {
    if (!isZoomed || !showCutsites || !allCutsites.length || seqLen <= 0) return []
    const positioned = allCutsites
      .map((cut) => {
        const bp = cut.topSnipPosition ?? cut.start
        const angle = signedAngle(bpToAngle(bp, seqLen, rotationRad))
        return { cut, bp, angle }
      })
      .filter((entry) => Math.abs(entry.angle) <= visibleHalfAngle)
      .sort((a, b) => a.angle - b.angle)

    const minSepRad = 28 / Math.max(zoomedRadius, 1)
    let lastLabelAngle = -Infinity
    return positioned.map((entry) => {
      const showLabel = entry.angle - lastLabelAngle >= minSepRad
      if (showLabel) lastLabelAngle = entry.angle
      return { ...entry, showLabel }
    })
  }, [isZoomed, showCutsites, allCutsites, seqLen, rotationRad, visibleHalfAngle, zoomedRadius])

  const viewBoxStr = useMemo(() => {
    if (!isZoomed && overviewLayout) {
      const pad = overviewCutsites.length > 0 ? 18 : 0
      const { minX, minY, width, height } = overviewLayout.viewBox
      return `${minX - pad} ${minY - pad} ${width + pad * 2} ${height + pad * 2}`
    }
    const calloutExtra = zoomedLayout?.calloutTopExtra ?? 0
    const apexOffset = Math.min(Math.max(viewport.h * 0.28, 125 + calloutExtra), 220 + calloutExtra * 0.6)
    const minY = -zoomedRadius - apexOffset
    return `${(-viewport.w * 0.5).toFixed(1)} ${minY.toFixed(1)} ${viewport.w.toFixed(1)} ${viewport.h.toFixed(1)}`
  }, [isZoomed, overviewLayout, overviewCutsites.length, zoomedLayout, viewport.w, viewport.h, zoomedRadius])

  const titleLines = useMemo(() => wrapPlasmidTitle(seqName), [seqName])

  const maxLane = packed.reduce((m, item) => Math.max(m, item.lane), 0)
  const selectionInnerR = isZoomed
    ? Math.max(
        (showBases ? zoomedRadius - 37 : showBaseRibbon ? zoomedRadius - 20 : zoomedRadius - 10) -
          (maxLane + 1) * (LANE_HEIGHT + LANE_GAP) -
          6,
        36,
      )
    : Math.max(R_LANE0_OUTER - (maxLane + 1) * (LANE_HEIGHT + LANE_GAP) - 6, 48)

  const clientPointToNearestBp = (clientX: number, clientY: number): number => {
    const svg = svgRef.current
    if (!svg || seqLen <= 0) return 0
    const ctm = svg.getScreenCTM()
    if (!ctm) return 0
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = clientY
    const local = pt.matrixTransform(ctm.inverse())
    const angle = Math.atan2(local.x, -local.y)
    return angleToBp(angle, seqLen, rotationRad)
  }

  const handleBackgroundClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragStateRef.current.moved) return
    const target = e.target as Element | null
    if (target?.closest('[data-annotation="true"]')) return
    const nearestCaretPos = clientPointToNearestBp(e.clientX, e.clientY)
    editorClicked?.({ nearestCaretPos, shiftHeld: e.shiftKey, event: e })
  }

  const handleBackgroundContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    const target = e.target as Element | null
    if (target?.closest('[data-annotation="true"]')) return
    e.preventDefault()
    if (hasSelection && selectionLayerRightClicked) {
      selectionLayerRightClicked({ event: e, annotation: selectionLayer })
      return
    }
    const nearestCaretPos = clientPointToNearestBp(e.clientX, e.clientY)
    backgroundRightClicked?.({ nearestCaretPos, shiftHeld: e.shiftKey, event: e })
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isZoomed || e.button !== 0) return
    const target = e.target as Element | null
    if (target?.closest('[data-annotation="true"]')) return
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startRotationDeg: rotationDeg,
      moved: false,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = dragStateRef.current
    if (!st.active) return
    const dx = e.clientX - st.startX
    if (Math.abs(dx) > 3) st.moved = true
    const deltaDeg = (dx / Math.max(zoomedRadius, 120)) * (180 / Math.PI)
    setRotationDeg(st.startRotationDeg + deltaDeg)
  }

  const handlePointerUp = () => {
    dragStateRef.current.active = false
    window.setTimeout(() => {
      dragStateRef.current.moved = false
    }, 0)
  }

  const handleMinimapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = minimapRef.current
    if (!svg || seqLen <= 0) return
    const rect = svg.getBoundingClientRect()
    const dx = e.clientX - (rect.left + rect.width * 0.5)
    const dy = e.clientY - (rect.top + rect.height * 0.5)
    const angle = normalizeAngle(Math.atan2(dx, -dy))
    setRotationDeg(-((angle / (Math.PI * 2)) * 360))
  }

  const stepRotate = (dir: -1 | 1) => {
    if (!isZoomed) {
      setRotationDeg((d) => (d + dir * 30) % 360)
      return
    }
    const stepDeg = Math.max(0.25, ((visibleHalfAngle * 0.65) * 180) / Math.PI)
    setRotationDeg((d) => d + dir * stepDeg)
  }

  const isSelectedItem = (item: NormalizedAnnotation<FeatureLike>) =>
    hasSelection && item.start === selectionLayer.start && item.end === selectionLayer.end

  const hoveredStyle = hoveredItem ? getFeatureVisualStyle(hoveredItem.feature) : null
  const sliderValue =
    zoom <= 1 ? 0 : Math.min(100, Math.round((Math.log(zoom) / Math.log(maxZoom)) * 100))

  // Minimap range info
  const centerBp = angleToBp(0, seqLen, rotationRad)
  const visibleBpApprox = Math.max(1, Math.round((visibleHalfAngle * 2 / (Math.PI * 2)) * seqLen))
  const miniStartBp = (((centerBp - Math.floor(visibleBpApprox / 2)) % Math.max(seqLen, 1)) + Math.max(seqLen, 1)) % Math.max(seqLen, 1)
  const miniEndBp = (miniStartBp + visibleBpApprox - 1) % Math.max(seqLen, 1)

  const activeRadius = isZoomed ? zoomedRadius : R_BACKBONE

  return (
    <div ref={containerRef} className={`gp-map-root ${isZoomed ? 'is-pannable' : ''}`}>
      <svg
        ref={svgRef}
        className="gp-map-svg"
        viewBox={viewBoxStr}
        preserveAspectRatio="xMidYMid meet"
        onClick={handleBackgroundClick}
        onContextMenu={handleBackgroundContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <defs>
          {!isZoomed &&
            overviewLayout &&
            packed.map((item) => {
              const arc = overviewLayout.internalPaths.get(item.id)
              if (!arc) return null
              return <path key={`tp-${item.id}`} id={`gp-arc-${item.id}`} d={arc.d} fill="none" />
            })}
          {isZoomed &&
            zoomedLayout &&
            zoomedLayout.visibleSegments.map((seg) =>
              seg.internalArc ? (
                <path key={`tp-${seg.key}`} id={`gp-zarc-${seg.key}`} d={seg.internalArc.d} fill="none" />
              ) : null,
            )}
        </defs>

        {/* Selection sector */}
        {hasSelection &&
          (() => {
            const sAngle = bpToAngle(selectionLayer.start, seqLen, rotationRad)
            const selArc = Math.min((selectionSpan / seqLen) * Math.PI * 2, Math.PI * 2 - 0.002)
            const eAngle = sAngle + selArc
            const clips = isZoomed
              ? clipAngleRangeToWindow(sAngle, eAngle, visibleHalfAngle)
              : [
                  {
                    clippedStart: sAngle,
                    clippedEnd: eAngle,
                    clippedStartEdge: false,
                    clippedEndEdge: false,
                  },
                ]
            return clips.map((c, idx) => {
              const wedgePath = buildCircularArcPath(
                selectionInnerR,
                activeRadius + 12,
                c.clippedStart,
                c.clippedEnd,
              )
              const pStartInner = polarToXY(selectionInnerR, c.clippedStart)
              const pStartOuter = polarToXY(activeRadius + 14, c.clippedStart)
              const pEndInner = polarToXY(selectionInnerR, c.clippedEnd)
              const pEndOuter = polarToXY(activeRadius + 14, c.clippedEnd)
              return (
                <g key={`sel-${idx}`} className="gp-selection-layer" pointerEvents="none">
                  <path d={wedgePath} fill="rgba(37, 99, 235, 0.12)" />
                  {!c.clippedStartEdge && (
                    <line
                      x1={pStartInner.x}
                      y1={pStartInner.y}
                      x2={pStartOuter.x}
                      y2={pStartOuter.y}
                      stroke="#2563EB"
                      strokeWidth={1.3}
                      strokeDasharray="3 2"
                    />
                  )}
                  {!c.clippedEndEdge && (
                    <line
                      x1={pEndInner.x}
                      y1={pEndInner.y}
                      x2={pEndOuter.x}
                      y2={pEndOuter.y}
                      stroke="#2563EB"
                      strokeWidth={1.3}
                      strokeDasharray="3 2"
                    />
                  )}
                </g>
              )
            })
          })()}

        {/* Search match highlights */}
        {searchLayers.flatMap((match, idx) => {
          const mSpan = getRangeSpan(match.start, match.end, seqLen, true)
          if (mSpan <= 0) return []
          const sAngle = bpToAngle(match.start, seqLen, rotationRad)
          const mArc = Math.max((mSpan / seqLen) * Math.PI * 2, 0.008)
          const clips = isZoomed
            ? clipAngleRangeToWindow(sAngle, sAngle + mArc, visibleHalfAngle)
            : [
                {
                  clippedStart: sAngle,
                  clippedEnd: sAngle + mArc,
                  clippedStartEdge: false,
                  clippedEndEdge: false,
                },
              ]
          return clips.map((c, cIdx) => (
            <path
              key={`search-${match.id ?? idx}-${cIdx}`}
              d={buildCircularArcPath(activeRadius - 5, activeRadius + 5, c.clippedStart, c.clippedEnd)}
              fill="rgba(245, 158, 11, 0.48)"
              stroke="#D97706"
              strokeWidth={0.9}
              pointerEvents="none"
            />
          ))
        })}

        {/* Primary backbone ring (use explicit arc path when zoomed to avoid huge-circle SVG bugs) */}
        {!isZoomed || visibleHalfAngle >= Math.PI - 0.02 ? (
          <circle
            cx={0}
            cy={0}
            r={activeRadius}
            fill="none"
            stroke="#111827"
            strokeWidth={2.3}
          />
        ) : (
          <path
            d={buildCircularStrokeArcPath(activeRadius, -visibleHalfAngle, visibleHalfAngle)}
            fill="none"
            stroke="#111827"
            strokeWidth={2.3}
          />
        )}

        {/* Overview mode: callouts + ticks + features + title */}
        {!isZoomed && overviewLayout && (
          <>
            <g className="gp-callout-lines">
              {overviewLayout.callouts.map((c) => {
                const style = getFeatureVisualStyle(c.item.feature)
                const hovered = hoveredItem?.id === c.item.id
                const selected = isSelectedItem(c.item)
                const stubX = c.labelX - c.side * 12
                const endX = c.labelX - c.side * 4
                const points = `${c.anchorX.toFixed(2)},${c.anchorY.toFixed(2)} ${c.elbowX.toFixed(2)},${c.elbowY.toFixed(2)} ${stubX.toFixed(2)},${c.labelY.toFixed(2)} ${endX.toFixed(2)},${c.labelY.toFixed(2)}`
                return (
                  <g key={`cline-${c.item.id}`} pointerEvents="none">
                    <polyline
                      points={points}
                      fill="none"
                      stroke={selected ? '#2563EB' : style.calloutText}
                      strokeWidth={hovered || selected ? 1.35 : 0.88}
                      strokeOpacity={hovered || selected ? 1 : 0.72}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <circle
                      cx={c.anchorX}
                      cy={c.anchorY}
                      r={hovered || selected ? 2.4 : 1.7}
                      fill={selected ? '#2563EB' : style.calloutText}
                      fillOpacity={hovered || selected ? 1 : 0.82}
                    />
                  </g>
                )
              })}
            </g>

            <g className="gp-ticks" pointerEvents="none">
              {overviewTicks.map((tick) => {
                const p1 = polarToXY(R_BACKBONE, tick.angle)
                const p2 = polarToXY(R_TICK_OUTER + (tick.isOrigin ? 1.5 : 0), tick.angle)
                const pt = polarToXY(R_TICK_TEXT, tick.angle)
                const normAngle = normalizeAngle(tick.angle)
                const deg = (normAngle * 180) / Math.PI
                const flipBottom = normAngle > Math.PI * 0.52 && normAngle < Math.PI * 1.48
                const textRot = flipBottom ? deg - 180 : deg
                return (
                  <g key={`tick-${tick.bp}-${tick.isOrigin ? 'o' : 'n'}`}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={tick.isOrigin ? '#111827' : '#475569'}
                      strokeWidth={tick.isOrigin ? 1.3 : 0.9}
                    />
                    <text
                      x={pt.x}
                      y={pt.y}
                      transform={`rotate(${textRot.toFixed(2)}, ${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={tick.isOrigin ? 'gp-tick-label is-origin' : 'gp-tick-label'}
                    >
                      {tick.label}
                    </text>
                  </g>
                )
              })}
            </g>

            <g className="gp-features">
              {packed.map((item) => {
                const style = getFeatureVisualStyle(item.feature)
                const isPrimer = primerSet.has(item.feature)
                const rOuter = R_LANE0_OUTER - item.lane * (LANE_HEIGHT + LANE_GAP)
                const rInner = Math.max(rOuter - LANE_HEIGHT, 24)
                const hovered = hoveredItem?.id === item.id
                const selected = isSelectedItem(item)
                const pathD = buildCircularArrowPath({
                  rInner,
                  rOuter,
                  startAngle: item.startAngle,
                  endAngle: item.endAngle,
                  direction: item.direction,
                })
                const hasInternal = overviewLayout.internalPaths.has(item.id)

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
                    {hasInternal && (
                      <text
                        fill={style.internalText}
                        className="gp-internal-label"
                        dominantBaseline="central"
                        pointerEvents="none"
                      >
                        <textPath href={`#gp-arc-${item.id}`} startOffset="50%" textAnchor="middle">
                          {item.name}
                        </textPath>
                      </text>
                    )}
                  </g>
                )
              })}
            </g>

            {overviewCutsites.length > 0 && (
              <g className="gp-cutsites">
                {overviewCutsites.map((entry) => {
                  const p1 = polarToXY(R_BACKBONE, entry.angle)
                  const p2 = polarToXY(R_BACKBONE + 8, entry.angle)
                  const pt = polarToXY(R_BACKBONE + 30, entry.angle)
                  const deg = (entry.angle * 180) / Math.PI
                  const flipBottom = entry.angle > Math.PI * 0.52 && entry.angle < Math.PI * 1.48
                  const textRot = flipBottom ? deg - 180 : deg
                  const active = hoveredCutsite?.id === entry.cut.id
                  return (
                    <g
                      key={`cut-${entry.cut.id}`}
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
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={active ? '#0D9488' : '#0F766E'}
                        strokeWidth={active ? 1.6 : 1.05}
                      />
                      {entry.showLabel && (
                        <text
                          x={pt.x}
                          y={pt.y}
                          transform={`rotate(${textRot.toFixed(2)}, ${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`}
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

            <g className="gp-callouts">
              {overviewLayout.callouts.map((c) => {
                const style = getFeatureVisualStyle(c.item.feature)
                const isPrimer = primerSet.has(c.item.feature)
                const hovered = hoveredItem?.id === c.item.id
                const selected = isSelectedItem(c.item)
                return (
                  <g
                    key={`callout-${c.item.id}`}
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
                    <text
                      x={c.labelX}
                      y={c.labelY}
                      textAnchor={c.side === 1 ? 'start' : 'end'}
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

            <g className="gp-center-title" pointerEvents="none">
              {titleLines.map((line, i) => {
                const totalOffset = (titleLines.length - 1) * 9.5
                const y = -10 - totalOffset + i * 19
                return (
                  <text
                    key={`title-${i}`}
                    x={0}
                    y={y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="gp-center-name"
                  >
                    {line}
                  </text>
                )
              })}
              <text
                x={0}
                y={titleLines.length > 1 ? 18 : 11}
                textAnchor="middle"
                dominantBaseline="central"
                className="gp-center-bp"
              >
                {`${formatBpNumber(seqLen)} bp`}
              </text>
            </g>
          </>
        )}

        {/* Zoomed arc mode: adaptive ticks, nucleotide bases, clipped features & callouts */}
        {isZoomed && zoomedLayout && (
          <>
            {/* Zoomed callout lines */}
            <g className="gp-callout-lines" pointerEvents="none">
              {zoomedLayout.zoomedCallouts.map((c) => {
                const style = getFeatureVisualStyle(c.item.feature)
                const hovered = hoveredItem?.id === c.item.id
                const selected = isSelectedItem(c.item)
                return (
                  <g key={`zcline-${c.item.id}`}>
                    <line
                      x1={c.anchorX}
                      y1={c.anchorY}
                      x2={c.labelX}
                      y2={c.labelY + 7}
                      stroke={selected ? '#2563EB' : style.calloutText}
                      strokeWidth={hovered || selected ? 1.3 : 0.85}
                      strokeOpacity={hovered || selected ? 1 : 0.72}
                    />
                    <circle
                      cx={c.anchorX}
                      cy={c.anchorY}
                      r={2}
                      fill={selected ? '#2563EB' : style.calloutText}
                    />
                  </g>
                )
              })}
            </g>

            {/* Adaptive major & minor ticks */}
            <g className="gp-ticks" pointerEvents="none">
              {zoomedTicks.map((tick) => {
                const p1 = polarToXY(zoomedRadius, tick.angle)
                const tickLen = tick.isMajor ? (tick.isOrigin ? 8 : 6) : 3.5
                const p2 = polarToXY(zoomedRadius + tickLen, tick.angle)
                const pt = polarToXY(zoomedRadius + 18, tick.angle)
                const deg = (tick.angle * 180) / Math.PI
                const norm = normalizeAngle(tick.angle)
                const flip = norm > Math.PI * 0.52 && norm < Math.PI * 1.48
                return (
                  <g key={`ztick-${tick.bp}`}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={tick.isOrigin ? '#111827' : tick.isMajor ? '#475569' : '#94A3B8'}
                      strokeWidth={tick.isOrigin ? 1.4 : tick.isMajor ? 1 : 0.75}
                    />
                    {tick.isMajor && (
                      <text
                        x={pt.x}
                        y={pt.y}
                        transform={`rotate(${(flip ? deg - 180 : deg).toFixed(2)}, ${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className={tick.isOrigin ? 'gp-tick-label is-origin' : 'gp-tick-label'}
                      >
                        {tick.label}
                      </text>
                    )}
                  </g>
                )
              })}
            </g>

            {/* Intermediate zoom base color ticks */}
            {showBaseRibbon && (
              <g className="gp-base-ribbon" pointerEvents="none">
                {visibleBases.map((entry) => {
                  const p1 = polarToXY(zoomedRadius - 4, entry.angle)
                  const p2 = polarToXY(zoomedRadius - 14, entry.angle)
                  return (
                    <line
                      key={`br-${entry.bpIndex}`}
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={getDnaBaseColor(entry.base)}
                      strokeWidth={Math.max(1.2, Math.min(pxPerBp * 0.75, 4))}
                    />
                  )
                })}
              </g>
            )}

            {/* Full base-pair resolution nucleotides (5'->3' and 3'<-5') */}
            {showBases && (
              <g className="gp-dna-bases" pointerEvents="none">
                {visibleBases.length > 0 && (() => {
                  const tagAngle = visibleBases[0].angle - (Math.PI * 2) / Math.max(seqLen, 1) * 0.9
                  const pTagFwd = polarToXY(zoomedRadius - 12, tagAngle)
                  const pTagRev = polarToXY(zoomedRadius - 25, tagAngle)
                  const deg = (tagAngle * 180) / Math.PI
                  return (
                    <>
                      <text
                        x={pTagFwd.x}
                        y={pTagFwd.y}
                        fontSize={9.5}
                        transform={`rotate(${deg.toFixed(2)}, ${pTagFwd.x.toFixed(2)}, ${pTagFwd.y.toFixed(2)})`}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="gp-strand-tag"
                      >
                        5&apos;
                      </text>
                      <text
                        x={pTagRev.x}
                        y={pTagRev.y}
                        fontSize={9.5}
                        transform={`rotate(${deg.toFixed(2)}, ${pTagRev.x.toFixed(2)}, ${pTagRev.y.toFixed(2)})`}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="gp-strand-tag"
                      >
                        3&apos;
                      </text>
                    </>
                  )
                })()}
                {visibleBases.map((entry) => {
                  const pFwd = polarToXY(zoomedRadius - 12, entry.angle)
                  const pRev = polarToXY(zoomedRadius - 25, entry.angle)
                  const norm = normalizeAngle(entry.angle)
                  const deg = (entry.angle * 180) / Math.PI
                  const flip = norm > Math.PI * 0.52 && norm < Math.PI * 1.48
                  const rot = flip ? deg - 180 : deg
                  const baseFontSize = Math.min(12, Math.max(9, pxPerBp * 0.8))
                  const isBoundary = entry.bpIndex === 0
                  return (
                    <g key={`base-${entry.bpIndex}`}>
                      {isBoundary && (
                        <line
                          x1={polarToXY(zoomedRadius - 32, bpToAngle(0, seqLen, rotationRad)).x}
                          y1={polarToXY(zoomedRadius - 32, bpToAngle(0, seqLen, rotationRad)).y}
                          x2={polarToXY(zoomedRadius + 2, bpToAngle(0, seqLen, rotationRad)).x}
                          y2={polarToXY(zoomedRadius + 2, bpToAngle(0, seqLen, rotationRad)).y}
                          stroke="#94A3B8"
                          strokeWidth={1}
                          strokeDasharray="2 2"
                        />
                      )}
                      <text
                        x={pFwd.x}
                        y={pFwd.y}
                        fontSize={baseFontSize}
                        transform={`rotate(${rot.toFixed(2)}, ${pFwd.x.toFixed(2)}, ${pFwd.y.toFixed(2)})`}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="gp-dna-base-fwd"
                      >
                        {entry.base}
                      </text>
                      <text
                        x={pRev.x}
                        y={pRev.y}
                        fontSize={baseFontSize}
                        transform={`rotate(${rot.toFixed(2)}, ${pRev.x.toFixed(2)}, ${pRev.y.toFixed(2)})`}
                        textAnchor="middle"
                        dominantBaseline="central"
                        className="gp-dna-base-rev"
                      >
                        {entry.complement}
                      </text>
                    </g>
                  )
                })}
              </g>
            )}

            {zoomedCutsites.length > 0 && (
              <g className="gp-cutsites">
                {zoomedCutsites.map((entry) => {
                  const p1 = polarToXY(zoomedRadius, entry.angle)
                  const p2 = polarToXY(zoomedRadius + 10, entry.angle)
                  const pt = polarToXY(zoomedRadius + 31, entry.angle)
                  const deg = (entry.angle * 180) / Math.PI
                  const norm = normalizeAngle(entry.angle)
                  const flip = norm > Math.PI * 0.52 && norm < Math.PI * 1.48
                  const rot = flip ? deg - 180 : deg
                  const active = hoveredCutsite?.id === entry.cut.id
                  return (
                    <g
                      key={`zcut-${entry.cut.id}`}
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
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={active ? '#0D9488' : '#0F766E'}
                        strokeWidth={active ? 1.7 : 1.15}
                      />
                      {entry.showLabel && (
                        <text
                          x={pt.x}
                          y={pt.y}
                          transform={`rotate(${rot.toFixed(2)}, ${pt.x.toFixed(2)}, ${pt.y.toFixed(2)})`}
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

            {/* Clipped feature arrows */}
            <g className="gp-features">
              {zoomedLayout.visibleSegments.map((seg) => {
                const { item } = seg
                const style = getFeatureVisualStyle(item.feature)
                const isPrimer = primerSet.has(item.feature)
                const hovered = hoveredItem?.id === item.id
                const selected = isSelectedItem(item)
                const pathD = buildCircularArrowPath({
                  rInner: seg.rInner,
                  rOuter: seg.rOuter,
                  startAngle: seg.startAngle,
                  endAngle: seg.endAngle,
                  direction: item.direction,
                  clipStart: seg.clipStart,
                  clipEnd: seg.clipEnd,
                })
                return (
                  <g
                    key={seg.key}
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
                    {seg.internalArc && (
                      <text
                        fill={style.internalText}
                        className="gp-internal-label"
                        dominantBaseline="central"
                        pointerEvents="none"
                      >
                        <textPath href={`#gp-zarc-${seg.key}`} startOffset="50%" textAnchor="middle">
                          {item.name}
                        </textPath>
                      </text>
                    )}
                  </g>
                )
              })}
            </g>

            {/* Zoomed callout labels */}
            <g className="gp-callouts">
              {zoomedLayout.zoomedCallouts.map((c) => {
                const style = getFeatureVisualStyle(c.item.feature)
                const isPrimer = primerSet.has(c.item.feature)
                const hovered = hoveredItem?.id === c.item.id
                const selected = isSelectedItem(c.item)
                return (
                  <g
                    key={`zcallout-${c.item.id}`}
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
                    <text
                      x={c.labelX}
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
          </>
        )}

        {/* Caret indicator when no range selected */}
        {!hasSelection &&
          caretPosition > -1 &&
          seqLen > 0 &&
          (() => {
            const angle = signedAngle(bpToAngle(caretPosition, seqLen, rotationRad))
            if (isZoomed && Math.abs(angle) > visibleHalfAngle) return null
            const pInner = polarToXY(activeRadius - (showBases ? 33 : 12), angle)
            const pOuter = polarToXY(activeRadius + 10, angle)
            const pText = polarToXY(activeRadius + (isZoomed ? 30 : 33), angle)
            const deg = (normalizeAngle(angle) * 180) / Math.PI
            const norm = normalizeAngle(angle)
            const flip = norm > Math.PI * 0.52 && norm < Math.PI * 1.48
            return (
              <g className="gp-caret" pointerEvents="none">
                <line
                  x1={pInner.x}
                  y1={pInner.y}
                  x2={pOuter.x}
                  y2={pOuter.y}
                  stroke="#2563EB"
                  strokeWidth={1.6}
                />
                <text
                  x={pText.x}
                  y={pText.y}
                  transform={`rotate(${(flip ? deg - 180 : deg).toFixed(2)}, ${pText.x.toFixed(2)}, ${pText.y.toFixed(2)})`}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="gp-caret-label"
                >
                  {formatBpNumber(caretPosition + 1)}
                </text>
              </g>
            )
          })()}
      </svg>

      {/* Hover inspector pill */}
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

      {/* Selection readout pill */}
      {hasSelection && !hoveredItem && !hoveredCutsite && (
        <div className="gp-selection-badge">
          {m.selectedRange(
            formatBpNumber(selectionLayer.start + 1),
            formatBpNumber(selectionLayer.end + 1),
            formatBpNumber(selectionSpan),
          )}
        </div>
      )}

      {/* Top-right circular minimap when zoomed */}
      {zoom > 1.3 && seqLen > 0 && (
        <div className="gp-minimap" title={m.minimapTitle}>
          <svg
            ref={minimapRef}
            width={52}
            height={52}
            viewBox="-26 -26 52 52"
            className="gp-minimap-svg"
            onClick={handleMinimapClick}
          >
            <circle cx={0} cy={0} r={19} fill="none" stroke="#CBD5E1" strokeWidth={3.5} />
            {(() => {
              const spanArc = Math.min(visibleHalfAngle * 2, Math.PI * 2 - 0.04)
              const centerStaticAngle = normalizeAngle(-rotationRad)
              const startA = centerStaticAngle - spanArc * 0.5
              const endA = centerStaticAngle + spanArc * 0.5
              return (
                <path
                  d={buildCircularStrokeArcPath(19, startA, endA)}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth={4}
                  strokeLinecap="round"
                />
              )
            })()}
          </svg>
          <span className="gp-minimap-range">
            {`${formatBpNumber(miniStartBp + 1)}..${formatBpNumber(miniEndBp + 1)}`}
          </span>
        </div>
      )}

      {/* Bottom-right zoom, base-level toggle, and rotation control capsule */}
      <div className="gp-map-controls" aria-label={m.circularControlsAria}>
        <button
          type="button"
          title={m.zoomOut}
          onClick={() => applyZoom(zoom / 1.35)}
        >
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
        <button
          type="button"
          title={m.zoomIn}
          onClick={() => applyZoom(zoom * 1.35)}
        >
          +
        </button>
        <span className="gp-zoom-readout">
          {showBases ? `${visibleBpApprox} bp` : zoom >= 10 ? `${zoom.toFixed(0)}×` : `${Math.round(zoom * 100)}%`}
        </span>
        <span className="gp-ctrl-sep" />
        <button
          type="button"
          className={`gp-base-btn ${showBases ? 'is-active' : ''}`}
          title={showBases ? m.toggleOverviewCircularTitle : m.toggleBaseLevelTitle}
          onClick={() => applyZoom(showBases ? 1 : baseZoom)}
        >
          {showBases ? m.btnOverview : m.btnBases}
        </button>
        <span className="gp-ctrl-sep" />
        <button
          type="button"
          title={isZoomed ? m.scrollLeftTitle : m.rotateCcwTitle}
          onClick={() => stepRotate(1)}
        >
          ↺
        </button>
        <button
          type="button"
          title={isZoomed ? m.scrollRightTitle : m.rotateCwTitle}
          onClick={() => stepRotate(-1)}
        >
          ↻
        </button>
        {(zoom > 1.01 || Math.abs(rotationDeg) > 0.01) && (
          <>
            <span className="gp-ctrl-sep" />
            <button
              type="button"
              className="gp-reset-btn"
              title={m.resetViewTitle}
              onClick={() => {
                setZoom(1)
                setRotationDeg(0)
              }}
            >
              {m.btnReset}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export const GeneiousCircularView = withEditorInteractions(GeneiousCircularViewInner)
