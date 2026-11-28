import type { ReactNode } from 'react'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { DECK_LIMITS } from '../../constants/decks.ts'
import { deckSize } from '../../game/decks/rules.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckCardList } from './DeckCardList.tsx'
import { HeroPowerDetails } from './HeroPowerDetails.tsx'
import { deckName } from './deckName.ts'

interface DeckSidebarProps {
  deck: DeckDefinition
  sideLabel: string
  text: GameText
  onRemove?: (cardId: string) => void
  nameField?: ReactNode
  showPower?: boolean
}

export function DeckSidebar({ deck, sideLabel, text, onRemove, nameField, showPower }: DeckSidebarProps) {
  const quantity = onRemove ? `${deckSize(deck.cards)} / ${DECK_LIMITS.size}` : undefined

  return (
    <aside className="free-battle__sidebar" aria-label={sideLabel}>
      <header>
        <span>{sideLabel}</span>
        {nameField ?? <h3>{deckName(deck, text)}</h3>}
        {quantity && <span>{text.freeBattle.cardCount.replace('{count}', quantity)}</span>}
        {showPower && <HeroPowerDetails heroId={deck.heroId} text={text} />}
      </header>
      <div className="free-battle__scroll">
        <DeckCardList entries={deck.cards} text={text} onRemove={onRemove} />
      </div>
    </aside>
  )
}
