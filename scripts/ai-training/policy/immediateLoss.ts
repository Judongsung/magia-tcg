import { planningPosition } from '../../../src/game/ai/planning.ts'
import { previewBattleAction } from '../../../src/game/battle/index.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { Candidate } from './actions.ts'
import { stable, visible } from './turnProof.ts'

// A pending choice, a roll or a hidden draw cannot establish the label.
function resolved(before: BattleState, after: BattleState, owner: PlayerIndex) {
  return !after.pendingChoice && !after.pendingSummon && stable(before, after, owner)
}

// Training only. A non-losing alternative need not win the game or even the turn.
export function immediateLosses(state: BattleState, owner: PlayerIndex, candidates: Candidate[]) {
  const defeated: number[] = []
  const alternatives: number[] = []
  const result = { defeated, alternatives }
  if (!visible(state, owner)) return result
  const other = opponent(owner)
  const possible: number[] = []
  const survivors: number[] = []
  for (const [i, { action }] of candidates.entries()) {
    const next = previewBattleAction(state, owner, state.randomState, action)
    if (!next) throw new Error('Unplayable training candidate ' + i)
    if (!resolved(state, next, owner)) continue
    if (next.result?.winner === other) possible.push(i)
    else survivors.push(i)
  }
  if (!possible.length) return result

  const { view, simulationSeed } = planningPosition(state, owner)
  function matches(i: number, loss: boolean) {
    const next = previewBattleAction(view, owner, simulationSeed, candidates[i].action)

    return next && resolved(view, next, owner) && (next.result?.winner === other) === loss
  }

  defeated.push(...possible.filter(i => matches(i, true)))
  if (defeated.length) alternatives.push(...survivors.filter(i => matches(i, false)))

  return result
}
