import assert from 'node:assert/strict'
import { dense, type Model } from '../../model.ts'
import { groupIndices, type Candidate } from '../../policy/actions.ts'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { contextEncoder, POOL } from '../../policy/pool.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'

const ACTION_PREFIX = 'action.'

// Keep all candidates in the original context. Only action-dependent columns
// and the penultimate embedding are allowed to distinguish two alternatives.
export function frozenFeatures(model: Model) {
  const spec = model.context?.entities
  assert.ok(spec?.observation && !spec.actions && model.context?.method === POOL.MEAN)
  const { encode, normalize, second, projection, last } = contextEncoder(model)
  const columns = model.columns.length
  const start = model.columns.findIndex(name => name.startsWith(ACTION_PREFIX))
  assert.ok(start > 0)
  const rawWidth = columns - start
  const options = entityOptions(spec)

  function extract(state: BattleState, owner: PlayerIndex, candidates: Candidate[]) {
    const { rows, entities } = entityInputs(state, owner, candidates, ...options)
    const group = groupIndices(candidates)
    const encoded = encode(rows, group, undefined, entities)
    const offset = dense(projection, encoded.context)
    const shared = [...encoded.context, ...encoded.zones!]
    const scores: number[] = []
    const arms = encoded.rows.map((row, i) => {
      const z = dense(second, row, offset)
      const x = normalize(rows.subarray(i * columns, (i + 1) * columns))
      scores.push(dense(last, z)[0])

      return [...x.subarray(start), ...z]
    })

    return { rows, entities, scores, shared, arms, group }
  }

  return { extract, rawWidth }
}

export type Features = ReturnType<ReturnType<typeof frozenFeatures>['extract']>
