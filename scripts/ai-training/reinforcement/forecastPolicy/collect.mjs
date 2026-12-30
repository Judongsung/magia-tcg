import assert from 'node:assert/strict'
import { BATTLE_PHASE } from '../../../../src/constants/battle/rules.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import { policyActions } from '../../policy/actions.ts'
import { sampleAction } from '../sampling.ts'
import { family } from '../league/schedule.ts'
import { START } from '../preference/balance/strata.ts'
import { turnStage } from '../preference/dataset/classify.ts'
import { currentState, packet } from './frozen.mjs'
import { launch, play } from './games.mjs'

function createGame(_root, policy, plan) {
  return (pair, setup) => {
    const rng = pair.map((_, seat) => ({ randomState: deriveSeed(plan.seed, setup.seed, setup.startingPlayer, seat) }))
    const rows = []
    const game = play(pair, setup, ({ state, owner, step }) => {
      if (state.phase !== BATTLE_PHASE.PLAYING || owner !== state.active) return policy.choose(state, owner)
      const { candidates, sampled } = policyActions(state, owner)
      if (candidates.length <= 1) return candidates[0]?.action
      const x = policy.features(state, owner, candidates)
      const { selected, oldLogProbability } = sampleAction(x.scores, plan.temperature, rng[owner])
      const seat = setup.startingPlayer === owner ? START.FIRST : START.SECOND
      const cell = [family(pair[owner]), turnStage(state.turn), seat].join('/')
      const context = currentState(state, owner)
      assert.ok(context.every(Number.isFinite))
      rows.push({ step, owner, cell, selected, oldLogProbability, sampled, count: candidates.length,
        context, inputs: packet(x) })

      return candidates[selected].action
    })

    return { ...game, rows }
  }
}

await launch(import.meta.url, 'train', createGame)
