import { createBeamStrategy } from '../../../src/game/ai/strategies/beam/index.ts'
import { TAUNT_FINISH_BEAM } from '../../../src/game/ai/strategies/beam/config.ts'
import type { chooseDefaultAction } from '../../../src/game/ai/gameplay.ts'
import type { Model } from '../model.ts'
import { collectActions } from './actions.ts'
import { encodeView } from './features.ts'
import { policyScorer } from './strategy.ts'

export const GUIDED_LIMIT = 12
const TOP_MOVES = 2

export function guidedPolicy(model: Model): typeof chooseDefaultAction {
  // Beam already masked the root. Never reshuffle or clone its view inside the sampler.
  const score = policyScorer(model, encodeView)
  const choose = createBeamStrategy({
    ...TAUNT_FINISH_BEAM,
    preserveCandidateOrder: true,
    sampler: {
      diverse: true,
      // Keep room for the mandatory end-turn candidate and at least one continuation.
      share: (available, width) => Math.min(TOP_MOVES + 1, Math.max(2, Math.floor(available / width))),
      select(state, owner, groups, count) {
        if (count <= 0 || !groups.length) return []
        const { candidates } = collectActions(state, owner, groups, undefined, false, model.featureVersion)
        if (candidates.length <= 1) return candidates.map(c => c.action)
        const { scores } = score(state, owner, candidates)

        return candidates.map(({ action }, i) => ({ action, score: scores[i] }))
          .sort((a, b) => b.score - a.score).slice(0, Math.min(count, TOP_MOVES)).map(item => item.action)
      },
    },
  })

  return (state, owner, weights, budget) => {
    const local = { used: 0, limit: budget ? Math.min(GUIDED_LIMIT, budget.limit - budget.used) : GUIDED_LIMIT }
    const action = choose(state, owner, weights, local)
    if (budget) budget.used += local.used

    return action
  }
}
