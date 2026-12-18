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
  const targetTokens = targets.map(id => JSON.stringify(entities.tokens[id])).sort()

  return JSON.stringify([Array.from(rows.subarray(start, start + POLICY_COLUMNS.length)),
    entities.tokens[source], entities.tokens[slot], targetTokens])
}
