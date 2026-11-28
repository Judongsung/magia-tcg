import { KeywordText } from './KeywordText.tsx'
import { useEffect, useMemo, useRef } from 'react'
import { HoverPopup } from './HoverPopup.tsx'
import type { CardHoverTarget } from './cardHoverTarget.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from './CardFrame.tsx'
import { cardKeywords } from './cardKeywords.ts'
import './card-hover-preview.css'

interface CardHoverPreviewProps extends CardHoverTarget {
  text: GameText
  onDismiss: () => void
}

export function CardHoverPreview({ card, text, anchor, onDismiss, activeTags }: CardHoverPreviewProps) {
  const keywords = useMemo(() => cardKeywords(card, text, activeTags), [card, text, activeTags])
  const list = useRef<HTMLDListElement>(null)

  useEffect(() => {
    const notes = list.current

    if (!notes) return
    notes.scrollTop = 0

    function scrollNotes(event: WheelEvent) {
      if (!notes || event.ctrlKey || !event.deltaY) return

      const max = notes.scrollHeight - notes.clientHeight
      if (event.deltaY > 0 ? notes.scrollTop >= max - 1 : notes.scrollTop <= 0) return

      const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? notes.clientHeight
        : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(notes).lineHeight) : 1

      event.preventDefault()
      notes.scrollTop += event.deltaY * unit
    }

    anchor.addEventListener('wheel', scrollNotes, { passive: false })

    return () => anchor.removeEventListener('wheel', scrollNotes)
  }, [anchor, keywords])

  const className = keywords.length ? 'card-hover-preview card-hover-preview--keywords' : 'card-hover-preview'

  return <HoverPopup anchor={anchor} className={className} onDismiss={onDismiss}>
    <CardFrame card={card} text={text} />
    {keywords.length > 0 && <dl ref={list} className="card-hover-keywords" aria-label={text.catalog.keywords}>
      {keywords.map(keyword => <div key={keyword.id}>
        <dt>{keyword.name}</dt>
        <dd><KeywordText {...keyword} /></dd>
      </div>)}
    </dl>}
  </HoverPopup>
}
