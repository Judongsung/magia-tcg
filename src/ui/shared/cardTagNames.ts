import type { GameText } from '../../locales/types.ts'

export function cardTagNames(tags: string[], text: GameText) {
  return [...new Set(tags)]
    .map(id => text.cardFrame.tags[id] ?? text.keywords[id]?.name)
    .filter(Boolean)
}
