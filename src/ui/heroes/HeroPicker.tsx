import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/portrait/DeckHeroArt.tsx'
import { DeckPicker } from '../decks/picker/DeckPicker.tsx'
import { HeroPowerDetails } from '../decks/portrait/HeroPowerDetails.tsx'
import { playableHeroesByFaction } from '../shared/factionOrder.ts'

export function HeroPicker({ text, selectedId, onSelect, previewPower, options: available = playableHeroesByFaction }: {
  options?: HeroDefinition[]; text: GameText; selectedId?: string; onSelect: (hero: HeroDefinition) => void; previewPower?: boolean
}) {
  const options = available.map(hero => ({
    id: hero.id,
    name: `${text.catalog.factions[hero.faction]} · ${text.heroes[hero.id].name}`,
    art: <DeckHeroArt deck={{ heroId: hero.id }} />,
    preview: previewPower && <HeroPowerDetails heroId={hero.id} text={text} />,
    select: () => onSelect(hero),
  }))

  return <DeckPicker options={options} currentId={selectedId} text={text} />
}
