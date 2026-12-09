import type { ReactNode } from 'react'
import type { BattleDeck } from '../../../game/decks/definition.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import { DECK_LIMITS, DECK_ISSUES } from '../../../constants/decks.ts'
import { deckSize } from '../../../game/decks/rules.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckCardList } from './DeckCardList.tsx'
import { HeroPowerDetails } from '../portrait/HeroPowerDetails.tsx'
import { deckName } from '../deckName.ts'
import './deck-sidebar.css'

interface DeckSidebarProps {
  deck: BattleDeck
  sideLabel: string
  text: GameText
  onRemove?: (cardId: string) => void
  nameField?: ReactNode
  deckDetails?: ReactNode
  showPower?: boolean
  hideCards?: boolean
  deckDescription?: string
  cardLimit?: number | null
  definitions?: ReadonlyMap<string, CardDefinition>
}

export function DeckSidebar({ deck, sideLabel, text, onRemove, nameField, deckDetails,
  showPower, hideCards, deckDescription, cardLimit = DECK_LIMITS[DECK_ISSUES.SIZE], definitions }: DeckSidebarProps) {
  const count = deckSize(deck.cards)
  const quantity = onRemove ? (cardLimit === null ? String(count) : `${count} / ${cardLimit}`) : undefined

  return (
    <aside className="deck-sidebar" aria-label={sideLabel}>
      <header>
        <span>{sideLabel}</span>
        {nameField ?? <h3>{deckName(deck, text)}</h3>}
        {deckDetails}
        {quantity && <span>{text.freeBattle.cardCount.replace('{count}', quantity)}</span>}
        {showPower && <HeroPowerDetails heroId={deck.heroId} text={text} />}
      </header>
      {deckDescription ? <p className="deck-sidebar__scroll deck-sidebar__description">{deckDescription}</p>
        : hideCards ? <p className="deck-sidebar__hidden-deck">{text.freeBattle.hiddenDeck}</p> : <div className="deck-sidebar__scroll">
        <DeckCardList entries={deck.cards} text={text} onRemove={onRemove} definitions={definitions} />
      </div>}
    </aside>
  )
}
