import { DRAG_THRESHOLD_PX } from '../../constants/battle/input.ts'
import { useEffect, useRef, useState, type PointerEvent, type MouseEvent } from 'react'

const SCROLL_EDGE = 36

interface Gesture {
  id: string
  pointer: number
  x: number
  y: number
  startX: number
  startY: number
  frame?: number
}

export function useItemReorder(move?: (from: string, to: string) => void, handleOnly = false) {
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const [targetId, setTargetId] = useState<string>()

  function stop() {
    const current = gesture.current

    if (current?.frame !== undefined) cancelAnimationFrame(current.frame)
    gesture.current = null
  }

  useEffect(() => stop, [])

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return

    suppressClick.current = false

    const element = event.target as HTMLElement
    const tile = element.closest<HTMLElement>('[data-reorder-id]')
    const id = tile?.dataset.reorderId

    if (!move || !id || !tile) return
    if ((handleOnly || event.pointerType === 'touch') && !element.closest('[data-reorder-handle]')) return

    tile.setPointerCapture(event.pointerId)
    gesture.current = { id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY }
  }

  function targetAt(grid: HTMLElement, current: Gesture) {
    const tile = document.elementFromPoint(current.x, current.y)?.closest<HTMLElement>('[data-reorder-id]')

    return tile && grid.contains(tile) ? tile.dataset.reorderId : undefined
  }

  function track(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current

    if (!current || current.pointer !== event.pointerId) return

    current.x = event.clientX
    current.y = event.clientY
    if (current.frame !== undefined || Math.hypot(current.x - current.startX, current.y - current.startY) < DRAG_THRESHOLD_PX) return

    suppressClick.current = true

    const grid = event.currentTarget

    function update() {
      if (!current || gesture.current !== current) return

      const bounds = grid.getBoundingClientRect()

      if (current.x >= bounds.left && current.x <= bounds.right && current.y >= bounds.top && current.y <= bounds.bottom) {
        const top = Math.max(0, SCROLL_EDGE - (current.y - bounds.top))
        const bottom = Math.max(0, SCROLL_EDGE - (bounds.bottom - current.y))

        grid.scrollTop += (bottom - top) / 3
      }
      setTargetId(targetAt(grid, current))
      current.frame = requestAnimationFrame(update)
    }

    update()
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const current = gesture.current

    if (!current || current.pointer !== event.pointerId) return

    if (event.type === 'pointerup' && current.frame !== undefined) {
      current.x = event.clientX
      current.y = event.clientY

      const target = targetAt(event.currentTarget, current)

      if (target && target !== current.id) move?.(current.id, target)
    }
    stop()
    setTargetId(undefined)
  }

  function preventDragClick(event: MouseEvent) {
    if (suppressClick.current && event.detail > 0) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return { targetId, bindings: { onPointerDown: start, onPointerMove: track, onPointerUp: finish,
    onPointerCancel: finish, onLostPointerCapture: finish, onClickCapture: preventDragClick } }
}
