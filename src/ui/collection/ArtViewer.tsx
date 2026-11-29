import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { GameText } from '../../locales/types.ts'
import { useBackdropDismiss } from '../shared/useBackdropDismiss.ts'
import { AssetImage } from '../shared/AssetImage.tsx'

const MIN_ZOOM = 1
const MAX_ZOOM = 5
const BUTTON_ZOOM_FACTOR = 1.25
const WHEEL_ZOOM_RATE = 0.002
const WHEEL_LINE_PIXELS = 16

interface ArtView {
  scale: number
  x: number
  y: number
}

const INITIAL_VIEW: ArtView = { scale: MIN_ZOOM, x: 0, y: 0 }

function imageGeometry(viewport: HTMLElement, image: HTMLImageElement) {
  const bounds = viewport.getBoundingClientRect()

  if (!bounds.width || !bounds.height || !image.naturalWidth || !image.naturalHeight) return

  const fit = Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight)

  return { bounds, width: image.naturalWidth * fit, height: image.naturalHeight * fit }
}

function constrainView(view: ArtView, geometry: NonNullable<ReturnType<typeof imageGeometry>>): ArtView {
  if (view.scale === MIN_ZOOM) return INITIAL_VIEW

  const maxX = Math.max(0, (geometry.width * view.scale - geometry.bounds.width) / 2)
  const maxY = Math.max(0, (geometry.height * view.scale - geometry.bounds.height) / 2)

  return {
    scale: view.scale,
    x: Math.max(-maxX, Math.min(maxX, view.x)),
    y: Math.max(-maxY, Math.min(maxY, view.y)),
  }
}

function zoomView(view: ArtView, geometry: NonNullable<ReturnType<typeof imageGeometry>>, multiplier: number, x = 0, y = 0): ArtView {
  const scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.scale * multiplier))
  const ratio = scale / view.scale

  if (scale === view.scale) return view

  return constrainView({ scale, x: x + (view.x - x) * ratio, y: y + (view.y - y) * ratio }, geometry)
}

export function ArtViewer({ src, name, labels }: { src?: string; name: string; labels: GameText['catalog'] }) {
  const viewer = useRef<HTMLDialogElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  const backdropDismiss = useBackdropDismiss()
  const [view, setView] = useState(INITIAL_VIEW)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const stage = viewport.current
    const art = image.current

    if (!stage || !art) return

    const zoom = (event: WheelEvent) => {
      const geometry = imageGeometry(stage, art)

      event.preventDefault()

      if (!geometry) return

      const { bounds } = geometry
      const x = event.clientX - bounds.left - bounds.width / 2
      const y = event.clientY - bounds.top - bounds.height / 2
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PIXELS
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? bounds.height : 1
      const multiplier = Math.exp(-event.deltaY * unit * WHEEL_ZOOM_RATE)

      setView(previous => zoomView(previous, geometry, multiplier, x, y))
    }

    const resize = new ResizeObserver(() => {
      const geometry = imageGeometry(stage, art)

      if (geometry) setView(previous => constrainView(previous, geometry))
    })

    stage.addEventListener('wheel', zoom, { passive: false })
    resize.observe(stage)

    return () => {
      stage.removeEventListener('wheel', zoom)
      resize.disconnect()
    }
  }, [src])

  function open() {
    setView(INITIAL_VIEW)
    drag.current = null
    backdropDismiss.reset()
    setDragging(false)
    viewer.current?.showModal()
  }

  function changeZoom(multiplier: number) {
    const stage = viewport.current
    const art = image.current

    if (!stage || !art) return

    const geometry = imageGeometry(stage, art)

    if (geometry) setView(previous => zoomView(previous, geometry, multiplier))
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || view.scale === MIN_ZOOM || drag.current) return

    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function moveArt(event: PointerEvent<HTMLDivElement>) {
    const pointer = drag.current
    const art = image.current

    if (!pointer || pointer.pointerId !== event.pointerId || !art) return

    const geometry = imageGeometry(event.currentTarget, art)
    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y

    pointer.x = event.clientX
    pointer.y = event.clientY

    if (geometry) {
      setView(previous => constrainView({ ...previous, x: previous.x + dx, y: previous.y + dy }, geometry))
    }
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return

    drag.current = null
    setDragging(false)
  }

  return <>
    <button type="button" className="menu-button" onClick={open}>
      {labels.enlargeArt}
    </button>
    <dialog className="catalog-art-viewer" ref={viewer} aria-label={name} {...backdropDismiss.bindings}
      onClose={event => event.stopPropagation()} onCancel={event => event.stopPropagation()}>
      <div className="catalog-art-viewer__stage">
        <div className="catalog-art-viewer__viewport" ref={viewport} data-zoomed={view.scale > MIN_ZOOM} data-dragging={dragging}
          onPointerDown={startDrag} onPointerMove={moveArt} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
          <AssetImage ref={image} loading="lazy" draggable={false} assetPath={src} alt={name}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
        </div>
        <div className="catalog-art-viewer__zoom">
          <button type="button" aria-label={labels.zoomOut} disabled={view.scale <= MIN_ZOOM}
            onClick={() => changeZoom(1 / BUTTON_ZOOM_FACTOR)}>−</button>
          <output aria-label={labels.zoomLevel}>{Math.round(view.scale * 100)}%</output>
          <button type="button" aria-label={labels.zoomIn} disabled={view.scale >= MAX_ZOOM}
            onClick={() => changeZoom(BUTTON_ZOOM_FACTOR)}>+</button>
        </div>
      </div>
      <form method="dialog"><button className="menu-button">{labels.closeArt}</button></form>
    </dialog>
  </>
}
