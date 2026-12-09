import type { ReactNode } from 'react'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import { battleHeroHealth, type BattleDeck } from '../../game/decks/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/portrait/DeckHeroArt.tsx'
import { HeroPowerDetails } from '../decks/portrait/HeroPowerDetails.tsx'
import './hero-details.css'

export function HeroDetails({ hero, deck, text, children }: { hero: HeroDefinition; deck?: BattleDeck; text: GameText; children?: ReactNode }) {
  const name = (deck && text.decks[deck.id]?.heroName) ?? text.heroes[hero.id].name

  return <>
    <div className="hero-details__portrait"><DeckHeroArt deck={deck ?? { heroId: hero.id }} /></div>
    {children}
    <h3>{name}</h3>
    <ul className="catalog-badges">
      <li>{text.catalog.factions[hero.faction]}</li>
      <li>{text.cardFrame.health} {battleHeroHealth(hero, deck)}</li>
    </ul>
    <HeroPowerDetails heroId={hero.id} text={text} />
  </>
}
