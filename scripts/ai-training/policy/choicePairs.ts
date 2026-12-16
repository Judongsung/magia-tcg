import { BATTLE_FIELD } from '../../../src/constants/battle/rules.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { Candidate } from './actions.ts'
import { sourceKey } from './actions.ts'
import { selectionCount } from './selectionCounts.ts'

export const CHOICE_TASK = { TIMING: 'timing', TARGETS: 'targets' } as const
export type ChoiceTask = typeof CHOICE_TASK[keyof typeof CHOICE_TASK]

function fixedFields({ action, displays }: Candidate) {
  if (!(BATTLE_FIELD.CHOICES in action) || !action.choices) return
  const { choices, ...rest } = action
  const key = [...(displays?.values() ?? [])].find(d => d?.multiple)?.multiple?.key
  if (key === undefined) return

  return JSON.stringify([rest, key, Object.entries(choices).filter(([k]) => displays?.get(k)?.multiple?.key !== key)])
}

// Compare playing this card now to the strongest alternative from another
// source. Two copies of the same card do not count as postponing the play.
export function choiceGroups(state: BattleState, owner: PlayerIndex, candidates: Candidate[], scores: number[]) {
  const hand = new Map(state.players[owner].hand.map(c => [c.instanceId, c.cardId]))
  const sources = candidates.map(({ action }) => BATTLE_FIELD.INSTANCE_ID in action
    ? hand.get(action.instanceId) ?? sourceKey(action) : sourceKey(action))
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
  const groups = new Map<string, number[]>()
  for (const index of order) {
    if (selectionCount(candidates[index]) === undefined) continue
    const key = sources[index]
    const group = groups.get(key) ?? []
    group.push(index)
    groups.set(key, group)
  }

  return [...groups].map(([source, indices]) => {
    const best = indices[0]
    const fixed = fixedFields(candidates[best])
    const others = order.find(i => sources[i] !== source)

    return { source, best, others, indices, targets: indices.filter(i => fixedFields(candidates[i]) === fixed) }
  })
}

export function targetAlternatives(candidates: Candidate[], indices: number[], selected: number, rows: Int8Array) {
  const width = rows.length / candidates.length
  const row = (i: number) => rows.subarray(i * width, (i + 1) * width)
  const result: number[] = []
  const add = (i?: number) => {
    if (i === undefined || !indices.includes(i)) return
    if (!result.some(j => row(i).every((v, k) => v === row(j)[k]))) result.push(i)
  }
  add(indices[0])
  add(selected)
  const byCount = [...indices].sort((a, b) => selectionCount(candidates[a])! - selectionCount(candidates[b])!)
  add(byCount[0])
  add(byCount.at(-1))
  if (result.length < 2) {
    for (const i of indices) {
      add(i)
      if (result.length >= 2) break
    }
  }

  return result
}
