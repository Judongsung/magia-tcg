import { useCallback, useEffect, useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react'
import { ART_ZOOM } from '../../../constants/artwork.ts'
import type { CardArtCrop } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { AssetImage } from './AssetImage.tsx'
import { artImageStyle } from './artImageStyle.ts'
import './art-viewer.css'

const BUTTON_ZOOM_FACTOR = 1.25
const WHEEL_ZOOM_RATE = .002
const WHEEL_LINE_PIXELS = 16
const CROP_MAX_VIEWPORT_HEIGHT = 62

interface ImageGeometry {
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}

interface ArtViewportProps {
  src?: string
  name: string
  labels: GameText['catalog']
  view: CardArtCrop
  setView: Dispatch<SetStateAction<CardArtCrop>>
  cropAspectRatio?: number
}

function imageOverflow(geometry: ImageGeometry | undefined, zoom: number) {
  if (!geometry) return { x: 0, y: 0 }

  return {
    x: Math.max(0, geometry.width * zoom - geometry.viewportWidth),
    y: Math.max(0, geometry.height * zoom - geometry.viewportHeight),
  }
}

function artPosition(offset: number, overflow: number) {
  return overflow > 0 ? Math.max(0, Math.min(1, .5 - offset / overflow)) : .5
}

function zoomArt(view: CardArtCrop, geometry: ImageGeometry, multiplier: number, x = 0, y = 0): CardArtCrop {
  const zoom = Math.max(ART_ZOOM.MIN, Math.min(ART_ZOOM.MAX, view.zoom * multiplier))

  if (zoom === view.zoom) return view

  const before = imageOverflow(geometry, view.zoom)
  const after = imageOverflow(geometry, zoom)
  const ratio = zoom / view.zoom

  return {
    zoom,
    x: artPosition(x + ((.5 - view.x) * before.x - x) * ratio, after.x),
    y: artPosition(y + ((.5 - view.y) * before.y - y) * ratio, after.y),
  }
}

export function ArtViewport({ src, name, labels, view, setView, cropAspectRatio }: ArtViewportProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const [geometry, setGeometry] = useState<ImageGeometry>()
  const [dragging, setDragging] = useState(false)
  const cover = cropAspectRatio !== undefined
  const overflow = imageOverflow(geometry, view.zoom)
  const canDrag = overflow.x > 0 || overflow.y > 0
  const imageStyle = cover ? artImageStyle({ ...view, origin: view }) : {
    transform: `translate(${(.5 - view.x) * overflow.x}px, ${(.5 - view.y) * overflow.y}px) scale(${view.zoom})`,
  }

  const measureImage = useCallback(() => {
    const bounds = viewport.current?.getBoundingClientRect()
    const art = image.current

    if (!bounds?.width || !bounds.height || !art?.naturalWidth || !art.naturalHeight) return

    const scaleX = bounds.width / art.naturalWidth
    const scaleY = bounds.height / art.naturalHeight
    const fit = cover ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY)

    setGeometry({
      width: art.naturalWidth * fit,
      height: art.naturalHeight * fit,
      viewportWidth: bounds.width,
      viewportHeight: bounds.height,
    })
  }, [cover])

  useEffect(() => {
    const stage = viewport.current

    if (!stage) return

    const resize = new ResizeObserver(measureImage)

    resize.observe(stage)

    return () => resize.disconnect()
  }, [measureImage])

  useEffect(() => {
    const stage = viewport.current

    if (!stage) return

    const zoom = (event: WheelEvent) => {
      event.preventDefault()
      if (!geometry) return

      const bounds = stage.getBoundingClientRect()
      const x = event.clientX - bounds.left - bounds.width / 2
      const y = event.clientY - bounds.top - bounds.height / 2
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PIXELS
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? bounds.height : 1
      const multiplier = Math.exp(-event.deltaY * unit * WHEEL_ZOOM_RATE)

      setView(previous => zoomArt(previous, geometry, multiplier, x, y))
    }

    stage.addEventListener('wheel', zoom, { passive: false })

    return () => stage.removeEventListener('wheel', zoom)
  }, [geometry, setView])

  function changeZoom(multiplier: number) {
    if (geometry) setView(previous => zoomArt(previous, geometry, multiplier))
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !canDrag || drag.current) return

    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function moveArt(event: PointerEvent<HTMLDivElement>) {
    const pointer = drag.current

    if (!pointer || pointer.pointerId !== event.pointerId) return

    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y

    pointer.x = event.clientX
    pointer.y = event.clientY
    setView(previous => {
      const extent = imageOverflow(geometry, previous.zoom)

      return {
        ...previous,
        x: artPosition((.5 - previous.x) * extent.x + dx, extent.x),
        y: artPosition((.5 - previous.y) * extent.y + dy, extent.y),
      }
    })
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return

    drag.current = null
    setDragging(false)
  }

  return <div className="art-viewer__stage" data-crop={cover}
    style={cover ? { maxWidth: `${cropAspectRatio * CROP_MAX_VIEWPORT_HEIGHT}dvh` } : undefined}>
    <div className="art-viewer__viewport" ref={viewport} data-pannable={canDrag} data-dragging={dragging}
      style={cover ? { aspectRatio: cropAspectRatio } : undefined}
      onPointerDown={startDrag} onPointerMove={moveArt} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
      <AssetImage ref={image} draggable={false} assetPath={src} alt={name} style={imageStyle} onLoad={measureImage} />
    </div>
    <div className="art-viewer__zoom">
      <button type="button" aria-label={labels.zoomOut} disabled={!geometry || view.zoom <= ART_ZOOM.MIN}
        onClick={() => changeZoom(1 / BUTTON_ZOOM_FACTOR)}>−</button>
      <output aria-label={labels.zoomLevel}>{Math.round(view.zoom * 100)}%</output>
      <button type="button" aria-label={labels.zoomIn} disabled={!geometry || view.zoom >= ART_ZOOM.MAX}
        onClick={() => changeZoom(BUTTON_ZOOM_FACTOR)}>+</button>
    </div>
  </div>
}
