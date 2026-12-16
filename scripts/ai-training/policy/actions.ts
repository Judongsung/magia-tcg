import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { distinctChoices } from '../../../src/game/ai/choiceCopies.ts'
import { actionAt, actionGroupSize, actionIndex, battleActionGroups, type BattleActionGroup } from '../../../src/game/battle/actions.ts'
import { selectionAt, type ChoiceDisplay } from '../../../src/game/battle/resolution/choicePlan.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { COUNT_VERSION, POLICY_VERSION } from './features.ts'
import { countSample } from './selectionCounts.ts'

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

export function policyActions(state: BattleState, owner: PlayerIndex, recorded?: BattleAction, retainRecorded = false, version = POLICY_VERSION) {
  const groups = state.phase === BATTLE_PHASE.PLAYING && !state.result
    ? battleActionGroups(state, owner, action => action.type !== BATTLE_ACTION.SURRENDER) : []

  return collectActions(state, owner, groups, recorded, retainRecorded, version)
}

export function collectActions(state: BattleState, owner: PlayerIndex, groups: Iterable<BattleActionGroup>,
  recorded?: BattleAction, retainRecorded = false, version = POLICY_VERSION) {
  const candidates: Candidate[] = []
  let selected = -1
  let sampled = false
  let restored = false

  for (const original of groups) {
    const { group, label } = distinctChoices(state, owner, original, recorded)
    const size = actionGroupSize(group)
    if (!size) continue
    const count = size > BigInt(MAX_PER_SOURCE) ? MAX_PER_SOURCE : Number(size)
    const placements = group.actions.length
    const start = candidates.length
    let nearest = 0
    let distance = size

    // Inference and teacher comparisons never depend on which action was recorded.
    if (size > BigInt(count)) sampled = true
    const stratified = version >= COUNT_VERSION && size > BigInt(count)
      ? countSample(group.choices, placements, count) : undefined
    for (let i = 0; i < count; i++) {
      const slot = i % placements
      const rounds = Math.ceil((count - slot) / placements)
      const choice = BigInt(Math.floor(i / placements)) * (size / BigInt(placements) - 1n) / BigInt(Math.max(1, rounds - 1))
      const index = stratified?.[i] ?? choice * BigInt(placements) + BigInt(slot)

      if (index === label) selected = candidates.length
      if (retainRecorded && label !== undefined && index % BigInt(placements) === label % BigInt(placements)) {
        const gap = index < label ? label - index : index - label
        if (gap < distance) {
          nearest = i
          distance = gap
        }
      }
      candidates.push(candidate(group, index))
    }

    // Only human examples replace the closest sample for this source and placement.
    // Use the exact instance IDs even when the original maps to an equivalent copy.
    if (retainRecorded && recorded && label !== undefined) {
      restored = selected < 0
      selected = start + nearest
      candidates[selected] = candidate(original, actionIndex(original, recorded)!)
    }
  }

  return { candidates, selected, sampled, restored }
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
