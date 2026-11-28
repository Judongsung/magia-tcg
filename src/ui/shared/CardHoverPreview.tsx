import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { CardHoverTarget } from './cardHoverTarget.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from './CardFrame.tsx'
import './card-hover-preview.css'

interface CardHoverPreviewProps extends CardHoverTarget {
  text: GameText
  onDismiss: () => void
}

export function CardHoverPreview({ card, text, anchor, onDismiss }: CardHoverPreviewProps) {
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
    <div className="card-hover-preview" ref={preview} role="tooltip">
      <CardFrame card={card} text={text} />
    </div>,
    anchor.closest('dialog') ?? document.body,
  )
}
