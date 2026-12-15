import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { chooseMulligan } from '../../../src/game/ai/mulligan.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { ACTIVATION, compile, type Model } from '../model.ts'
import { policyActions } from './actions.ts'
import { encodeCandidates, POLICY_COLUMNS, POLICY_VERSION } from './features.ts'

export function isPolicy(model: Model) {
  return model.layers.at(-1)?.activation === ACTIVATION.POLICY
}

export function compilePolicy(model: Model) {
  return compile(model, POLICY_VERSION, POLICY_COLUMNS, ACTIVATION.POLICY)
}

// Scores are logits within a decision. Argmax needs neither a softmax nor a successor position.
export function policyStrategy(model: Model) {
  const predict = compilePolicy(model)
  const width = POLICY_COLUMNS.length

  return (state: BattleState, owner: PlayerIndex): BattleAction | undefined => {
    if (state.result) return
    if (state.phase === BATTLE_PHASE.MULLIGAN) {
      const player = state.players[owner]

      return player.mulliganDone ? undefined : chooseMulligan(player, battleCards(state))
    }
    if (decisionOwner(state) !== owner) return
    const { candidates } = policyActions(state, owner)
    if (candidates.length <= 1) return candidates[0]?.action

    const rows = encodeCandidates(state, owner, candidates)
    let best = -Infinity
    let selected = 0

    for (let i = 0; i < candidates.length; i++) {
      const score = predict(rows.subarray(i * width, (i + 1) * width))
      if (score > best) {
        best = score
        selected = i
      }
    }

    return candidates[selected].action
  }
}
