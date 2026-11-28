import type { UserDeck } from './definition.ts'

export function orderedUserDecks(decks: UserDeck[], savedIds: string[]) {
  const remaining = new Map(decks.map(deck => [deck.id, deck]))
  const ordered: UserDeck[] = []

  for (const id of savedIds) {
    const deck = remaining.get(id)

    if (deck) {
      ordered.push(deck)
      remaining.delete(id)
    }
  }

  const byCreation = [...remaining.values()].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))

  return [...ordered, ...byCreation]
}

export function moveUserDeck(decks: UserDeck[], fromId: string, toId: string) {
  const from = decks.findIndex(deck => deck.id === fromId)
  const to = decks.findIndex(deck => deck.id === toId)

  if (from < 0 || to < 0 || from === to) return decks

  const ordered = [...decks]
  const [moved] = ordered.splice(from, 1)

  ordered.splice(to, 0, moved)

  return ordered
}
