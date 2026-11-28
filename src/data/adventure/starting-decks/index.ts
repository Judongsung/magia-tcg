import { startingDeckFiles } from '#adventure-starting-decks'

export function adventureStartingCards(heroId: string) {
  const preset = startingDeckFiles[`./${heroId}.json`]

  if (preset?.heroId !== heroId) throw new Error(`Missing or mismatched adventure starting deck: ${heroId}`)

  return structuredClone(preset.cards)
}
