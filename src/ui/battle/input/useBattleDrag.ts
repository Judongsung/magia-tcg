import { DRAG_THRESHOLD_PX } from '../../../constants/battle/input.ts'
import { useRef, useState, type PointerEvent } from 'react'

interface Gesture {
  pointerId: number
  source: HTMLElement
  x: number
  y: number
  ghost?: HTMLElement
}

export function useBattleDrag(begin: (source: HTMLElement) => void, drop: (target: Element | null) => void, cancel: () => void) {
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const [dragging, setDragging] = useState(false)

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return

    suppressClick.current = false

    const source = (event.target as Element).closest<HTMLElement>('[data-drag-source]')

    if (!source) return

    source.setPointerCapture(event.pointerId)
    gesture.current = { pointerId: event.pointerId, source, x: event.clientX, y: event.clientY }
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const current = gesture.current

    if (!current || current.pointerId !== event.pointerId) return
    if (!current.ghost) {
      if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < DRAG_THRESHOLD_PX) return

      const face = current.source.querySelector('.arena-face')
      const bounds = (face ?? current.source).getBoundingClientRect()
      const ghost = current.source.cloneNode(true) as HTMLElement

      ghost.removeAttribute('data-drag-source')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.inert = true
      ghost.classList.add('arena-drag-ghost')
      Object.assign(ghost.style, { width: bounds.width + 'px', height: bounds.height + 'px' })
      event.currentTarget.append(ghost)
      current.ghost = ghost
      suppressClick.current = true
      setDragging(true)
      begin(current.source)
    }

    current.ghost.style.left = event.clientX + 'px'
    current.ghost.style.top = event.clientY + 'px'
  }

  function finish(event: PointerEvent<HTMLElement>, cancelled: boolean) {
    const current = gesture.current

    if (!current || current.pointerId !== event.pointerId) return

    gesture.current = null
    if (!current.ghost) return

    current.ghost.remove()
    setDragging(false)
    if (cancelled) cancel()
    else drop(document.elementFromPoint(event.clientX, event.clientY))
  }

  return {
    dragging,
    bindings: {
      onPointerDown, onPointerMove,
      onPointerUp: (event: PointerEvent<HTMLElement>) => finish(event, false),
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => finish(event, true),
      onPointerCancel: (event: PointerEvent<HTMLElement>) => finish(event, true),
      onClickCapture: (event: React.MouseEvent) => {
        if (suppressClick.current && event.detail > 0) {
          event.preventDefault()
          event.stopPropagation()
        }
      },
    },
  }
}
