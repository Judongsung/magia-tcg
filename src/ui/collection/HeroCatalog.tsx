import { useState } from 'react'
import { officialHeroes } from '../../catalog/heroes/index.ts'
import { ArtViewer } from './ArtViewer.tsx'
import type { GameText } from '../../locales/types.ts'
import { HeroDetails } from '../heroes/HeroDetails.tsx'
import { HeroPicker } from '../heroes/HeroPicker.tsx'
import { FilterTabs } from '../shared/FilterTabs.tsx'
import { factionOrder, playableHeroesByFaction, workshopHeroesByFaction } from '../shared/factionOrder.ts'

const HERO_GROUP = {
  BASE: 'base',
  NPC: 'npc',
  WORKSHOP: 'workshop',
} as const

type HeroGroup = (typeof HERO_GROUP)[keyof typeof HERO_GROUP]

const NPC_HEROES = officialHeroes.filter(hero => hero.opponentOnly).sort(factionOrder)

export function HeroCatalog({ text }: { text: GameText }) {
  const [group, setGroup] = useState<HeroGroup>(HERO_GROUP.BASE)
  const [selectedId, setSelectedId] = useState<string>()
  const labels = text.catalog
  const tabs = [
    { id: HERO_GROUP.BASE, name: labels.baseHeroes },
    { id: HERO_GROUP.NPC, name: labels.npcHeroes },
    { id: HERO_GROUP.WORKSHOP, name: text.title.workshop },
  ]
  const entries = {
    [HERO_GROUP.BASE]: playableHeroesByFaction,
    [HERO_GROUP.NPC]: NPC_HEROES,
    [HERO_GROUP.WORKSHOP]: workshopHeroesByFaction(),
  }[group]
  const selected = entries.find(hero => hero.id === selectedId) ?? entries[0]

  return <div className="hero-catalog">
    <FilterTabs label={labels.heroGroup} options={tabs} selected={group} onSelect={setGroup} />
    {selected ? <div className="catalog-body">
      <HeroPicker key={group} options={entries} text={text} selectedId={selected.id} onSelect={hero => setSelectedId(hero.id)} />
      <aside className="catalog-detail" aria-label={text.heroes[selected.id].name}>
        <HeroDetails hero={selected} text={text}>
          <ArtViewer src={selected.portraitUrl} name={text.heroes[selected.id].name} labels={labels} />
        </HeroDetails>
      </aside>
    </div> : <p className="catalog-scroll" role="status">{labels.noHeroes}</p>}
  </div>
}
