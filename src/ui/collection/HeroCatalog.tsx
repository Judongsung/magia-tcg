import { useState } from 'react'
import { ArtViewer } from './ArtViewer.tsx'
import type { GameText } from '../../locales/types.ts'
import { HeroDetails } from '../heroes/HeroDetails.tsx'
import { HeroPicker } from '../heroes/HeroPicker.tsx'
import { heroesByFaction } from '../shared/factionOrder.ts'

export function HeroCatalog({ text }: { text: GameText }) {
  const [selected, setSelected] = useState(heroesByFaction[0])

  return <div className="catalog-body">
    <HeroPicker options={heroesByFaction} text={text} selectedId={selected?.id} onSelect={setSelected} />
    {selected && <aside className="catalog-detail" aria-label={text.heroes[selected.id].name}>
      <HeroDetails hero={selected} text={text}>
        <ArtViewer src={selected.portraitUrl} name={text.heroes[selected.id].name} labels={text.catalog} />
      </HeroDetails>
    </aside>}
  </div>
}
