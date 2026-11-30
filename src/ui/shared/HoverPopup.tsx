import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const CENTERED_POPUP_STYLE = { top: '50%', left: '50%', translate: '-50% -50%' }

export function HoverPopup({ anchor, className, onDismiss, children, centered, style }: {
  anchor: HTMLElement; className: string; onDismiss: () => void; children: ReactNode
  centered?: boolean; style?: CSSProperties
}) {
  const preview = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = preview.current

    if (!element) return

    function position(popup: HTMLElement) {
      const row = anchor.getBoundingClientRect()
      const { width, height } = popup.getBoundingClientRect()
      const gap = 8
      const rightLimit = document.documentElement.clientWidth - width - gap
      const bottomLimit = document.documentElement.clientHeight - height - gap
      let left = row.left - width - gap
      let top = row.top + (row.height - height) / 2
      const opensLeft = left >= gap

      if (!opensLeft) {
        left = row.right + gap
        if (left > rightLimit) {
          left = row.left
          top = row.top >= height + gap ? row.top - height - gap : row.bottom + gap
        }
      }
      popup.toggleAttribute('data-opens-left', opensLeft)
      popup.style.left = `${Math.max(gap, Math.min(left, rightLimit))}px`
      popup.style.top = `${Math.max(gap, Math.min(top, bottomLimit))}px`
    }

    const dismissOnScroll = (event: Event) => {
      if (!(event.target instanceof Node && element.contains(event.target))) onDismiss()
    }

    const observer = centered ? undefined : new ResizeObserver(() => position(element))

    if (observer) {
      position(element)
      observer.observe(element)
    }

    window.addEventListener('scroll', dismissOnScroll, true)
    window.addEventListener('resize', onDismiss)

    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', dismissOnScroll, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [anchor, centered, onDismiss])

  // Stay in the active modal's layer but outside the list's clipped scroll area.
  return createPortal(
    <div className={className} ref={preview} role="tooltip" style={centered ? { ...CENTERED_POPUP_STYLE, ...style } : style}>
      {children}
    </div>,
    anchor.closest('dialog') ?? document.body,
  )
}
