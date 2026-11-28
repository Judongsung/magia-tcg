import { DeckHeroArt } from './DeckHeroArt.tsx'
import { deckName } from './deckName.ts'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import './deck-portrait.css'

interface DeckPortraitProps {
  deck: DeckDefinition
  text: GameText
  sideLabel: string
  selected: boolean
  onInspect: () => void
}

export function DeckPortrait({ deck, text, sideLabel, selected, onInspect }: DeckPortraitProps) {
  const name = text.decks[deck.id]?.heroName ?? text.heroes[deck.heroId].name

  return (
    <section className="deck-portrait" aria-label={sideLabel}>
      <button type="button" className="deck-portrait__face" onClick={onInspect}
        aria-pressed={selected} aria-label={`${sideLabel} · ${name} · ${text.freeBattle.viewCards}`}>
        <DeckHeroArt deck={deck} />
        <span className="deck-portrait__caption">
          <span>{sideLabel}</span>
          <strong>{name}</strong>
        </span>
      </button>
      <h2>{deckName(deck, text)}</h2>
    </section>
  )
}
