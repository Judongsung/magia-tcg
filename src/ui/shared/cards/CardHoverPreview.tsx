import { KeywordText } from '../KeywordText.tsx'
import { useContext, useEffect, useMemo, useRef } from 'react'
import { CardProgressContext } from './cardProgressContext.ts'
import { HoverPopup } from '../overlays/HoverPopup.tsx'
import type { CardHoverTarget } from './cardHoverTarget.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardFrame } from './CardFrame.tsx'
import { cardKeywords } from './cardKeywords.ts'
import { bindHoverScroll } from '../overlays/bindHoverScroll.ts'
import './card-hover-preview.css'

interface CardHoverPreviewProps extends CardHoverTarget {
  text: GameText
  onDismiss: () => void
  notesOnly?: boolean
}

export function CardHoverPreview({ card, text, anchor, onDismiss, activeTags, owner = 0, notesOnly }: CardHoverPreviewProps) {
  const keywords = useMemo(() => cardKeywords(card, text, activeTags), [card, text, activeTags])
  const progress = useContext(CardProgressContext)?.(card, owner) ?? []
  const hasNotes = keywords.length > 0 || progress.length > 0
  const list = useRef<HTMLDListElement>(null)

  useEffect(() => {
    const notes = list.current

    if (notes) return bindHoverScroll(anchor, notes)
  }, [anchor, keywords])

  if (notesOnly && !hasNotes) return null

  const className = hasNotes && !notesOnly ? 'card-hover-preview card-hover-preview--keywords' : 'card-hover-preview'

  return <HoverPopup anchor={anchor} className={className} onDismiss={onDismiss}>
    {!notesOnly && <CardFrame card={card} text={text} />}
    {hasNotes && <dl ref={list} className="card-hover-keywords">
      {progress.length > 0 && <div>
        <dt>{text.battle.conditionHeading}</dt>
        {progress.map(line => <dd key={line}>{line}</dd>)}
      </div>}
      {keywords.map(keyword => <div key={keyword.id}>
        <dt>{keyword.name}</dt>
        <dd><KeywordText {...keyword} /></dd>
      </div>)}
    </dl>}
  </HoverPopup>
}
