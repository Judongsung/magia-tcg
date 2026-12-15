import { officialCardsById } from '../../../../catalog/cards/index.ts'
import type { CardDefinition } from '../../../../game/cards/definition.ts'
import { KeywordText } from '../../KeywordText.tsx'
import { KeywordMark } from '../../KeywordMark.tsx'
import { useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { CardProgressContext } from '../cardProgressContext.ts'
import { BattleCardViewContext } from '../battleCardViewContext.ts'
import { HoverPopup } from '../../overlays/HoverPopup.tsx'
import type { CardHoverTarget } from './cardHoverTarget.ts'
import type { GameText } from '../../../../locales/types.ts'
import { CardFrame } from '../CardFrame.tsx'
import { cardKeywords } from './cardKeywords.ts'
import { bindHoverScroll } from '../../overlays/bindHoverScroll.ts'
import './card-hover-preview.css'

interface CardHoverPreviewProps extends CardHoverTarget {
  text: GameText
  onDismiss: () => void
  findCard?: (id: string) => CardDefinition | undefined
  notesOnly?: boolean
  discardAtTurnEnd?: boolean
  extraNotes?: ReactNode
}

export function CardHoverPreview({ card, text, anchor, onDismiss, activeTags, stats, currentCost, discardAtTurnEnd, owner = 0, notesOnly, findCard, extraNotes }: CardHoverPreviewProps) {
  const keywords = useMemo(() => cardKeywords(card, text, activeTags, discardAtTurnEnd), [card, text, activeTags, discardAtTurnEnd])
  const progress = useContext(CardProgressContext)?.(card, owner) ?? []
  const battle = useContext(BattleCardViewContext)

  const ids = new Set(text.cards[card.id].textParts?.flatMap(part =>
    typeof part !== 'string' && 'cardId' in part && part.cardId !== card.id ? [part.cardId] : []))
  const related = [...ids].flatMap(id => {
    const definition = findCard?.(id) ?? (battle?.cards ?? officialCardsById).get(id)

    return definition && text.cards[id] ? [<CardFrame key={id} card={definition} text={text} />] : []
  })

  return <CardHoverPopup extraNotes={extraNotes} related={related} anchor={anchor} onDismiss={onDismiss} keywords={keywords} progress={{ heading: text.battle.conditionHeading, lines: progress }}>
    {!notesOnly && <CardFrame card={card} owner={owner} stats={stats} currentCost={currentCost} discardAtTurnEnd={discardAtTurnEnd} activeTags={activeTags} text={text} />}
  </CardHoverPopup>
}

export function CardHoverPopup({ anchor, onDismiss, keywords, progress, children, related, extraNotes }: {
  anchor: HTMLElement
  onDismiss: () => void
  keywords: (GameText['keywords'][string] & { id: string })[]
  progress?: { heading: string; lines: string[] }
  related?: ReactNode[]
  children?: ReactNode
  extraNotes?: ReactNode
}) {
  const hasNotes = Boolean(extraNotes) || keywords.length > 0 || Boolean(progress?.lines.length)
  const layout = useRef<HTMLDivElement>(null)
  const notes = useRef<HTMLDListElement>(null)
  const references = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const unbind = [layout.current, notes.current, references.current].flatMap(column =>
      column ? [bindHoverScroll(anchor, column)] : [])

    return () => unbind.forEach(dispose => dispose())
  }, [anchor, keywords, hasNotes, related?.length])

  if (!children && !hasNotes && !related?.length) return null

  return <HoverPopup anchor={anchor} className="card-hover-preview" columnsRef={layout} onDismiss={onDismiss}>
    <div className="card-hover-layout" ref={layout}>
      {children}
      {hasNotes && <dl className="card-hover-keywords" ref={notes}>
        {extraNotes}
        {!!progress?.lines.length && <div>
          <dt>{progress.heading}</dt>
          {progress.lines.map(line => <dd key={line}>{line}</dd>)}
        </div>}
        {keywords.map(keyword => <div key={keyword.id}>
          <dt>{keyword.name}<KeywordMark id={keyword.id} /></dt>
          <dd><KeywordText {...keyword} /></dd>
        </div>)}
      </dl>}
      {!!related?.length && <div className="card-hover-related" ref={references}>{related}</div>}
    </div>
  </HoverPopup>
}
