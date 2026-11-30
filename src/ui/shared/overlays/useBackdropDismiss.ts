import { useRef, type PointerEvent } from 'react'

function isBackdropPointer(event: PointerEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false

  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
  const { clientX, clientY } = event

  return clientX < left || clientX >= right || clientY < top || clientY >= bottom
}

export function useBackdropDismiss() {
  const backdropPointer = useRef<number | null>(null)

  function reset() {
    backdropPointer.current = null
  }

  function onPointerDown(event: PointerEvent<HTMLDialogElement>) {
    backdropPointer.current = event.button === 0 && isBackdropPointer(event) ? event.pointerId : null
  }

  function onPointerUp(event: PointerEvent<HTMLDialogElement>) {
    if (backdropPointer.current !== event.pointerId) return

    reset()

    if (isBackdropPointer(event)) event.currentTarget.close()
  }

  return { bindings: { onPointerDown, onPointerUp, onPointerCancel: reset }, reset }
}
