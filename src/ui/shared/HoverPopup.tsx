import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function HoverPopup({ anchor, className, onDismiss, children }: {
  anchor: HTMLElement; className: string; onDismiss: () => void; children: ReactNode
}) {
  const preview = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = preview.current
    if (!element) return
    const row = anchor.getBoundingClientRect()
    const { width, height } = element.getBoundingClientRect()
    const gap = 8
    const rightLimit = document.documentElement.clientWidth - width - gap
    const bottomLimit = document.documentElement.clientHeight - height - gap
    let left = row.left - width - gap
    let top = row.top + (row.height - height) / 2
    if (left < gap) {
      left = row.right + gap
      if (left > rightLimit) {
        left = row.left
        top = row.top >= height + gap ? row.top - height - gap : row.bottom + gap
      }
    }
    element.style.left = `${Math.max(gap, Math.min(left, rightLimit))}px`
    element.style.top = `${Math.max(gap, Math.min(top, bottomLimit))}px`

    window.addEventListener('scroll', onDismiss, true)
    window.addEventListener('resize', onDismiss)
    return () => {
      window.removeEventListener('scroll', onDismiss, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [anchor, onDismiss])

  // Stay in the active modal's layer but outside the list's clipped scroll area.
  return createPortal(
    <div className={className} ref={preview} role="tooltip">
      {children}
    </div>,
    anchor.closest('dialog') ?? document.body,
  )
}
