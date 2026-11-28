import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'

export function cardKeywords(card: CardDefinition, text: GameText, activeTags: readonly string[] = []) {
  const definitions = Object.entries(text.keywords).sort(([, a], [, b]) => b.name.length - a.name.length)
  const copy = text.cards[card.id]
  const lines = [copy.text]
  const ids = new Set<string>()

  for (const effect of Object.values(copy.effects ?? {})) {
    if (effect.text) lines.push(effect.text)
    for (const option of Object.values(effect.options ?? {})) lines.push(option.name, option.text ?? '')
  }

  // Prefer the full keyword (e.g. 흡혈 중독) when glossary names overlap.
  for (const line of lines) {
    for (let offset = 0; offset < line.length;) {
      const match = definitions.find(([, keyword]) => line.startsWith(keyword.name, offset))

      if (match) ids.add(match[0])
      offset += match ? match[1].name.length : 1
    }
  }

  for (const id of [...card.tags, ...activeTags]) {
    if (Object.hasOwn(text.keywords, id)) ids.add(id)
  }

  return [...ids].map(id => ({ id, ...text.keywords[id] }))
}
