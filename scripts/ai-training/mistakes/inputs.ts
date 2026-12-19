import { createHash } from 'node:crypto'
import type { entityInputs } from '../policy/entities.ts'
import { POLICY_COLUMNS } from '../policy/features.ts'

type Input = ReturnType<typeof entityInputs>

export function decisionKey(input: Input, chosen: number) {
  return createHash('sha256').update(input.rows).update(JSON.stringify([input.entities, chosen])).digest('hex')
}

// The entity encoder keeps source and slot separate and pools selected targets.
// Different instance IDs alone cannot distinguish two actions.
export function actionKey({ rows, entities }: Input, index: number) {
  const start = index * POLICY_COLUMNS.length
  const [source, slot, ...targets] = entities.refs[index]
  function token(id: number) {
    if (!entities.edges || id < 0) return entities.tokens[id]
    const neighbors = new Map<number, number[]>()
    for (const [from, to, type] of entities.edges) {
      if (from !== id) continue
      const types = neighbors.get(to) ?? []
      types.push(type)
      neighbors.set(to, types)
    }
    const links = Array.from(neighbors, ([to, types]) => JSON.stringify([entities.tokens[to], types.sort()]))

    return [entities.tokens[id], links.sort()]
  }
  const targetTokens = targets.map(id => JSON.stringify(token(id))).sort()

  return JSON.stringify([Array.from(rows.subarray(start, start + POLICY_COLUMNS.length)),
    token(source), token(slot), targetTokens])
}
