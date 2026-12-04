import type { GameText } from '../../../locales/types.ts'

export function keywordNames(text: GameText) {
  return { ...text.cardFrame.tags, ...Object.fromEntries(Object.entries(text.keywords).map(([id, keyword]) => [id, keyword.name])) }
}

export function toggleSetting<T>(opened: Set<T>, id: T) {
  const next = new Set(opened)

  if (next.has(id)) next.delete(id)
  else next.add(id)

  return next
}
