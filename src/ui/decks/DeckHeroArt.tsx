import { heroes } from '../../data/heroes/index.ts'
import type { DeckDefinition } from '../../game/decks/definition.ts'
import { AssetImage } from '../shared/artwork/AssetImage.tsx'

export function DeckHeroArt({ deck }: { deck: Pick<DeckDefinition, 'heroId' | 'heroPresentation'> }) {
  const hero = heroes.find(entry => entry.id === deck.heroId)
  const portrait = deck.heroPresentation?.portraitUrl ?? hero?.portraitUrl
  const crop = deck.heroPresentation?.portraitCrop ?? hero?.portraitCrop

  const position = crop && `${crop.x * 100}% ${crop.y * 100}%`

  return <AssetImage assetPath={portrait} style={crop && {
    objectPosition: position,
    transform: `scale(${crop.zoom})`,
    transformOrigin: position,
  }} />
}
