import { KeywordText } from '../KeywordText.tsx'
import { KeywordMark } from '../KeywordMark.tsx'
import { useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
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

export function CardHoverPreview({ card, text, anchor, onDismiss, activeTags, stats, currentCost, owner = 0, notesOnly }: CardHoverPreviewProps) {
  const keywords = useMemo(() => cardKeywords(card, text, activeTags), [card, text, activeTags])
  const progress = useContext(CardProgressContext)?.(card, owner) ?? []

  return <CardHoverPopup anchor={anchor} onDismiss={onDismiss} keywords={keywords} progress={{ heading: text.battle.conditionHeading, lines: progress }}>
    {!notesOnly && <CardFrame card={card} owner={owner} stats={stats} currentCost={currentCost} activeTags={activeTags} text={text} />}
  </CardHoverPopup>
}

export function CardHoverPopup({ anchor, onDismiss, keywords, progress, children }: {
  anchor: HTMLElement
  onDismiss: () => void
  keywords: (GameText['keywords'][string] & { id: string })[]
  progress?: { heading: string; lines: string[] }
  children?: ReactNode
}) {
  const hasNotes = keywords.length > 0 || Boolean(progress?.lines.length)
  const list = useRef<HTMLDListElement>(null)

  useEffect(() => {
    const notes = list.current

    if (notes) return bindHoverScroll(anchor, notes)
  }, [anchor, keywords])

  if (!children && !hasNotes) return null

  const className = hasNotes && children ? 'card-hover-preview card-hover-preview--keywords' : 'card-hover-preview'

  return <HoverPopup anchor={anchor} className={className} onDismiss={onDismiss}>
    {children}
    {hasNotes && <dl ref={list} className="card-hover-keywords">
      {!!progress?.lines.length && <div>
        <dt>{progress.heading}</dt>
        {progress.lines.map(line => <dd key={line}>{line}</dd>)}
      </div>}
      {keywords.map(keyword => <div key={keyword.id}>
        <dt>{keyword.name}<KeywordMark id={keyword.id} /></dt>
        <dd><KeywordText {...keyword} /></dd>
      </div>)}
    </dl>}
  </HoverPopup>
}
