import { startingDeckFiles } from '#adventure-starting-decks'
import { playableOfficialHeroes } from '../../heroes/index.ts'

function startingDeckFor(heroId: string) {
  const preset = startingDeckFiles[`./${heroId}.json`]

  return preset?.heroId === heroId ? preset : undefined
}

export const adventureHeroes = playableOfficialHeroes.filter(hero => startingDeckFor(hero.id))

export function adventureStartingCards(heroId: string) {
  const preset = startingDeckFor(heroId)

  if (!preset) throw new Error(`Missing or mismatched adventure starting deck: ${heroId}`)

  return structuredClone(preset.cards)
}
