import type { ReactNode } from 'react'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { DECK_LIMITS } from '../../constants/decks.ts'
import { deckSize } from '../../game/decks/rules.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckCardList } from './DeckCardList.tsx'
import { deckName } from './deckName.ts'

interface DeckSidebarProps {
  deck: DeckDefinition
  sideLabel: string
  text: GameText
  onRemove?: (cardId: string) => void
  nameField?: ReactNode
}

export function DeckSidebar({ deck, sideLabel, text, onRemove, nameField }: DeckSidebarProps) {
  const count = deckSize(deck.cards)
  const quantity = onRemove ? `${count} / ${DECK_LIMITS.size}` : String(count)
  return (
    <aside className="free-battle__sidebar" aria-label={sideLabel}>
      <header>
        <span>{sideLabel}</span>
        {nameField ?? <h3>{deckName(deck, text)}</h3>}
        <span>{text.freeBattle.cardCount.replace('{count}', quantity)}</span>
      </header>
      <div className="free-battle__scroll">
        <DeckCardList entries={deck.cards} text={text} onRemove={onRemove} />
      </div>
    </aside>
  )
}
