import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { chooseMulligan } from '../../../src/game/ai/mulligan.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { ACTIVATION, compile, type Model } from '../model.ts'
import { compileContext } from './pool.ts'
import { cardSelections } from './selectedCards.ts'
import { groupIndices, policyActions, type Candidate } from './actions.ts'
import { encodeCandidates, policyColumns, POLICY_VERSION } from './features.ts'
import { entityInputs, entityOptions } from './entities.ts'
import type { DefinitionIndex } from './definitions.ts'

export function isPolicy(model: Model) {
  return model.layers.at(-1)?.activation === ACTIVATION.POLICY
}

export function compilePolicy(model: Model) {
  return compile(model, model.featureVersion, policyColumns(model.featureVersion), ACTIVATION.POLICY)
}

export function compileDecision(model: Model) {
  if (model.context) return compileContext(model)
  const predict = compilePolicy(model)
  const width = model.columns.length

  return (rows: Int8Array, groups: number[]) => {
    if (rows.length !== groups.length * width) throw new Error('Incomplete policy decision')

    return groups.map((_, i) => predict(rows.subarray(i * width, (i + 1) * width)))
  }
}

export function policyScorer(model: Model, encode = encodeCandidates, catalog?: DefinitionIndex) {
  if (model.context?.entities && (model.featureVersion !== POLICY_VERSION || encode !== encodeCandidates)) {
    throw new Error('Entity scoring requires the current policy encoding')
  }
  const predict = compileDecision(model)

  return (state: BattleState, owner: PlayerIndex, candidates: Candidate[]) => {
    const selected = model.context?.cards && cardSelections()
    const spec = model.context?.entities
    const input = spec && entityInputs(state, owner, candidates, ...entityOptions(spec, catalog))
    const rows = input?.rows ?? encode(state, owner, candidates, model.featureVersion, selected)
    const scores = predict(rows, groupIndices(candidates), selected, input?.entities)

    return { rows, scores, entities: input?.entities }
  }
}

// Scores are logits within a decision. Argmax needs neither a softmax nor a successor position.
export function policyStrategy(model: Model, score = policyScorer(model)) {
  return (state: BattleState, owner: PlayerIndex): BattleAction | undefined => {
    if (state.result) return
    if (state.phase === BATTLE_PHASE.MULLIGAN) {
      const player = state.players[owner]

      return player.mulliganDone ? undefined : chooseMulligan(player, battleCards(state))
    }
    if (decisionOwner(state) !== owner) return
    const { candidates } = policyActions(state, owner, undefined, false, model.featureVersion)
    if (candidates.length <= 1) return candidates[0]?.action

    const { scores } = score(state, owner, candidates)
    let selected = 0

    for (let i = 1; i < scores.length; i++) if (scores[i] > scores[selected]) selected = i

    return candidates[selected].action
  }
}
