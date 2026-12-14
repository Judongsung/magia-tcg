import type { StatContribution } from '../../../game/battle/board/calculateBoardAuras.ts'

type Line = Pick<StatContribution, 'kind' | 'attack' | 'health' | 'remainingTurns'> & { count: number }

export function statModifierGroups(modifiers: readonly StatContribution[]) {
  const groups = new Map<string | undefined, Line[]>()

  for (const { source, kind, attack, health, remainingTurns } of modifiers) {
    const id = source?.cardId
    const lines = groups.get(id) ?? []
    const match = lines.find(line => line.kind === kind && line.attack === attack
      && line.health === health && line.remainingTurns === remainingTurns)

    if (match) match.count++
    else lines.push({ kind, attack, health, remainingTurns, count: 1 })
    groups.set(id, lines)
  }

  return [...groups].map(([cardId, lines]) => ({ cardId, lines }))
}
