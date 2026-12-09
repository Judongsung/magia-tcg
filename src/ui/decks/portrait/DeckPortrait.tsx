import { DeckHeroArt } from './DeckHeroArt.tsx'
import { deckName } from '../deckName.ts'
import type { ReactNode } from 'react'
import type { BattleDeck, DeckDefinition } from '../../../game/decks/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import './deck-portrait.css'

interface DeckPortraitProps {
  deck: DeckDefinition
  text: GameText
  sideLabel: string
  selected: boolean
  onInspect: () => void
  children?: ReactNode
}

export function DeckPortrait({ deck, text, sideLabel, selected, onInspect, children }: DeckPortraitProps) {
  return <section className="deck-portrait" aria-label={sideLabel}>
    <DeckPortraitFace deck={deck} text={text} inspection={{ sideLabel, selected, onInspect }} />
    <h2>{deckName(deck, text)}</h2>
    {children}
  </section>
}

export function DeckPortraitFace({ deck, text, inspection }: {
  deck: BattleDeck; text: GameText
  inspection?: Pick<DeckPortraitProps, 'sideLabel' | 'selected' | 'onInspect'>
}) {
  const name = text.decks[deck.id]?.heroName ?? text.heroes[deck.heroId]?.name ?? text.freeBattle.unavailableHero
  const portrait = <>
    <DeckHeroArt deck={deck} />
    <span className="deck-portrait__caption">
      {inspection && <span>{inspection.sideLabel}</span>}
      <strong>{name}</strong>
    </span>
  </>

  if (inspection) {
    return <button type="button" className="deck-portrait__face" onClick={inspection.onInspect}
      aria-pressed={inspection.selected} aria-label={`${inspection.sideLabel} · ${name} · ${text.freeBattle.viewCards}`}>
      {portrait}
    </button>
  }

  return <div className="deck-portrait__face">{portrait}</div>
}
