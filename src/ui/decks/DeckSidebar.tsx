import type { ReactNode } from 'react'
import type { BattleDeck } from '../../game/decks/definition.ts'
import type { CardDefinition } from '../../game/cards/definition.ts'
import { DECK_LIMITS, DECK_ISSUES } from '../../constants/decks.ts'
import { deckSize } from '../../game/decks/rules.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckCardList } from './DeckCardList.tsx'
import { HeroPowerDetails } from './HeroPowerDetails.tsx'
import { deckName } from './deckName.ts'

interface DeckSidebarProps {
  deck: BattleDeck
  sideLabel: string
  text: GameText
  onRemove?: (cardId: string) => void
  nameField?: ReactNode
  deckDetails?: ReactNode
  showPower?: boolean
  hideCards?: boolean
  definitions?: ReadonlyMap<string, CardDefinition>
}

export function DeckSidebar({ deck, sideLabel, text, onRemove, nameField, deckDetails, showPower, hideCards, definitions }: DeckSidebarProps) {
  const quantity = onRemove ? `${deckSize(deck.cards)} / ${DECK_LIMITS[DECK_ISSUES.SIZE]}` : undefined

  return (
    <aside className="free-battle__sidebar" aria-label={sideLabel}>
      <header>
        <span>{sideLabel}</span>
        {nameField ?? <h3>{deckName(deck, text)}</h3>}
        {deckDetails}
        {quantity && <span>{text.freeBattle.cardCount.replace('{count}', quantity)}</span>}
        {showPower && <HeroPowerDetails heroId={deck.heroId} text={text} />}
      </header>
      {hideCards ? <p className="free-battle__hidden-deck">{text.freeBattle.hiddenDeck}</p> : <div className="free-battle__scroll">
        <DeckCardList entries={deck.cards} text={text} onRemove={onRemove} definitions={definitions} />
      </div>}
    </aside>
  )
}
