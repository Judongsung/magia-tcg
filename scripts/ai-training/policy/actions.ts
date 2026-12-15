import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { actionAt, actionGroupSize, actionIndex, battleActionGroups, type BattleActionGroup } from '../../../src/game/battle/actions.ts'
import { selectionAt, type ChoiceDisplay } from '../../../src/game/battle/resolution/choicePlan.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'

// Limit combinatorial selections per source without dropping an entire playable card.
export const MAX_PER_SOURCE = 48
export interface Candidate {
  action: BattleAction
  displays?: Map<string, ChoiceDisplay | undefined>
}

function candidate(group: BattleActionGroup, index: bigint): Candidate {
  const action = actionAt(group, index)!
  if (!(BATTLE_FIELD.CHOICES in action) || !action.choices) return { action }

  const displays = new Map<string, ChoiceDisplay | undefined>()
  selectionAt(group.choices, index / BigInt(group.actions.length), displays)

  return { action, displays }
}

export function policyActions(state: BattleState, owner: PlayerIndex, recorded?: BattleAction) {
  if (state.phase !== BATTLE_PHASE.PLAYING || state.result) return collectActions([])

  return collectActions(battleActionGroups(state, owner, action => action.type !== BATTLE_ACTION.SURRENDER), recorded)
}

export function collectActions(groups: Iterable<BattleActionGroup>, recorded?: BattleAction) {
  const candidates: Candidate[] = []
  let selected = -1
  let sampled = false

  for (const group of groups) {
    const size = actionGroupSize(group)
    if (!size) continue
    const count = size > BigInt(MAX_PER_SOURCE) ? MAX_PER_SOURCE : Number(size)
    const label = recorded && actionIndex(group, recorded)
    const placements = group.actions.length

    // Stratify the choices for each slot separately. The recorded label never affects sampling.
    if (size > BigInt(count)) sampled = true
    for (let i = 0; i < count; i++) {
      const slot = i % placements
      const rounds = Math.ceil((count - slot) / placements)
      const choice = BigInt(Math.floor(i / placements)) * (size / BigInt(placements) - 1n) / BigInt(Math.max(1, rounds - 1))
      const index = choice * BigInt(placements) + BigInt(slot)

      if (index === label) selected = candidates.length
      candidates.push(candidate(group, index))
    }
  }

  return { candidates, selected, sampled }
}

export function sourceKey(action: BattleAction) {
  if (action.type === BATTLE_ACTION.ATTACK) return [action.type, action.attackerId].join('/')
  if (BATTLE_FIELD.INSTANCE_ID in action) return [action.type, action.instanceId].join('/')

  return action.type
}

export function groupIndices(candidates: Candidate[]) {
  const first = new Map<string, number>()

  return candidates.map(({ action }, i) => {
    const key = sourceKey(action)
    if (!first.has(key)) first.set(key, i)

    return first.get(key)!
  })
}
