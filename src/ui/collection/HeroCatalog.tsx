import { useState } from 'react'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { HeroPowerDetails } from '../decks/HeroPowerDetails.tsx'
import { HeroPicker } from '../shared/HeroPicker.tsx'
import { heroesByFaction } from '../shared/factionOrder.ts'

export function HeroCatalog({ text }: { text: GameText }) {
  const [selected, setSelected] = useState(heroesByFaction[0])

  return <div className="catalog-body">
    <HeroPicker text={text} selectedId={selected?.id} onSelect={setSelected} />
    {selected && <aside className="catalog-detail" aria-label={text.heroes[selected.id].name}>
      <div className="hero-catalog__portrait"><DeckHeroArt deck={{ heroId: selected.id }} /></div>
      <h3>{text.heroes[selected.id].name}</h3>
      <ul className="catalog-badges">
        <li>{text.catalog.factions[selected.faction]}</li>
        <li>{text.cardFrame.health} {selected.maxHealth}</li>
      </ul>
      <HeroPowerDetails heroId={selected.id} text={text} />
    </aside>}
  </div>
}
