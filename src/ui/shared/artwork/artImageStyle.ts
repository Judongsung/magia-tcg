import type { CardDefinition } from '../../../game/cards/definition.ts'

export function artImageStyle(crop?: CardDefinition['artCrop']) {
  if (!crop) return

  return {
    objectPosition: `${crop.x * 100}% ${crop.y * 100}%`,
    transformOrigin: crop.origin && `${crop.origin.x * 100}% ${crop.origin.y * 100}%`,
    transform: `scale(${crop.zoom})`,
  }
}
