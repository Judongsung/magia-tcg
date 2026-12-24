import assert from 'node:assert/strict'
import { BATTLE_PHASE } from '../../../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../../../../src/game/battle/setup/setup.ts'
import type { BattleState } from '../../../../../src/game/battle/types.ts'
import type { DeckDefinition } from '../../../../../src/game/decks/definition.ts'
import { policyActions } from '../../../policy/actions.ts'
import { describe } from './classify.ts'
import { caseId, fingerprint, type Position } from './format.ts'

// Rebuild from pre-decision information only. Derive the choice displays from the
// engine so pending choices and multiple selections keep their original structure.
export function restorePosition(position: Position, decks: ReadonlyMap<string, DeckDefinition>, catalog: string) {
  const [a, b] = position.deckIds.map(key => decks.get(key))
  assert.ok(a && b)
  let state = createSimulationBattle([a, b], position.seed, position.startingPlayer)
  for (const entry of position.prefix) state = applyBattleAction(state, entry.owner, entry.action)

  return inspectPosition(position, state, catalog)
}

export function inspectPosition(position: Position, state: BattleState, catalog: string) {
  const { prefix, step, owner, seed, matchId, turn, tier, split, original, alternative, id } = position
  assert.equal(step, prefix.length + 1)
  assert.equal(id, caseId(catalog, position))
  assert.equal(fingerprint(state), position.stateHash, 'Battle rules or replay changed for ' + id)
  assert.ok(state.phase === BATTLE_PHASE.PLAYING && !state.result && state.turn === turn && decisionOwner(state) === owner)
  const { candidates, sampled } = policyActions(state, owner)
  assert.ok(!sampled && candidates[original] && candidates[alternative])
  assert.deepEqual(JSON.parse(JSON.stringify(candidates.map(c => c.action))), position.actions)
  const index = { id, seed, matchId, step, turn, owner, split, tier,
    ...describe(state, owner, candidates[original], candidates[alternative]) }

  return { state, candidates, index }
}
