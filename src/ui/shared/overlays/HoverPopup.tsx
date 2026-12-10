import { useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const CENTERED_POPUP_STYLE = { top: '50%', left: '50%', translate: '-50% -50%' }

export function HoverPopup({ id, anchor, className, onDismiss, children, centered, style, columnsRef }: {
  id?: string
  anchor: HTMLElement; className: string; onDismiss: () => void; children: ReactNode
  centered?: boolean; style?: CSSProperties; columnsRef?: RefObject<HTMLElement | null>
}) {
  const preview = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = preview.current

    if (!element) return

    const columns = columnsRef?.current
    const firstColumn = columns && getComputedStyle(columns).flexWrap === 'nowrap' ? columns.firstElementChild : null

    function position(popup: HTMLElement) {
      const row = anchor.getBoundingClientRect()
      const { width, height } = popup.getBoundingClientRect()
      const gap = 8
      const rightLimit = document.documentElement.clientWidth - width - gap
      const bottomLimit = document.documentElement.clientHeight - height - gap
      const right = row.right + gap
      const left = row.left - width - gap
      const opensRight = right <= rightLimit
      const opensLeft = !opensRight && left >= gap
      const referenceHeight = firstColumn?.getBoundingClientRect().height ?? height
      let popupLeft = opensLeft ? left : right
      let top = row.top + (row.height - referenceHeight) / 2

      if (!opensRight && !opensLeft) {
        popupLeft = row.left
        top = row.top >= height + gap ? row.top - height - gap : row.bottom + gap
      }
      const popupTop = Math.max(gap, Math.min(top, bottomLimit))

      popup.toggleAttribute('data-opens-left', opensLeft)
      popup.style.left = `${Math.max(gap, Math.min(popupLeft, rightLimit))}px`
      popup.style.top = `${popupTop}px`
      if (firstColumn) {
        popup.style.setProperty('--hover-column-offset', `${Math.max(0, top - popupTop)}px`)
        popup.style.setProperty('--hover-height', `${height}px`)
      }
    }

    const dismissOnScroll = (event: Event) => {
      if (!(event.target instanceof Node && element.contains(event.target))) onDismiss()
    }

    const observer = centered ? undefined : new ResizeObserver(() => position(element))

    if (observer) {
      position(element)
      observer.observe(element)
      if (firstColumn) observer.observe(firstColumn)
    }

    window.addEventListener('scroll', dismissOnScroll, true)
    window.addEventListener('resize', onDismiss)

    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', dismissOnScroll, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [anchor, centered, onDismiss, columnsRef])

  // Stay in the active modal's layer but outside the list's clipped scroll area.
  return createPortal(
    <div id={id} className={className} ref={preview} role="tooltip" style={centered ? { ...CENTERED_POPUP_STYLE, ...style } : style}>
      {children}
    </div>,
    anchor.closest('dialog') ?? document.body,
  )
}
