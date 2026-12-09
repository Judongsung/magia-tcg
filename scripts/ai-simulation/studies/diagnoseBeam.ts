import { isDeepStrictEqual } from 'node:util'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AI_SETTINGS, SEARCH_POLICY } from '../../../src/constants/battle/ai.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { chooseBeamAction } from '../../../src/game/ai/strategies/beam/index.ts'
import { BEAM_POLICIES } from '../../../src/game/ai/strategies/beam/policies.ts'
import { LEAF } from '../../../src/game/ai/strategies/beam/followups.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleAction, BattleResult, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { PHASE } from '../compare.ts'
import { recordedMatches, verifyLog } from '../results/logs.ts'
import { MAX_ACTIONS } from '../matches/match.ts'

const WIDE_LIMIT = AI_SETTINGS.MAX_PREVIEWS * 4
const POLICY = BEAM_POLICIES[SEARCH_POLICY.COMBINED]
const TURN_FRACTIONS = [0.25, 0.75]
const REASON = { ABSENT: 'not-previewed', OPEN: 'no-completed-line', SCORED: 'completed-line', SHORTCUT: 'shortcut' } as const

function alternativeResult(state: BattleState, owner: PlayerIndex, action: BattleAction, step: number) {
  let next = applyBattleAction(state, owner, action)

  for (let i = step; !next.result && i < MAX_ACTIONS; i++) {
    const actor = decisionOwner(next)
    const decision = chooseBeamAction(next, actor, undefined, { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }, POLICY)

    if (!decision) throw new Error(`Missing continuation at turn ${next.turn}`)
    next = applyBattleAction(next, actor, decision)
  }
  if (!next.result) throw new Error('Counterfactual exceeded action limit')

  return next.result
}

function inspect(state: BattleState, owner: PlayerIndex, recorded: BattleAction) {
  const candidates = new Map<string, number | null>()
  const budget = { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }
  const ordinary = chooseBeamAction(state, owner, undefined, budget, POLICY, (first, _action, _depth, leaf, score) => {
    const key = JSON.stringify(first)
    const previous = candidates.get(key)

    if (leaf === LEAF.COMPLETE) candidates.set(key, Math.max(previous ?? -Infinity, score))
    else if (previous === undefined) candidates.set(key, null)
  })
  if (!isDeepStrictEqual(ordinary, recorded)) throw new Error('Baseline decision differs from the recorded action')

  const wideBudget = { used: 0, limit: WIDE_LIMIT }
  const wide = chooseBeamAction(state, owner, undefined, wideBudget, POLICY)
  if (!wide) throw new Error('Missing wide search decision')
  if (isDeepStrictEqual(ordinary, wide)) return

  const wideScore = candidates.get(JSON.stringify(wide))
  const reason = !candidates.size ? REASON.SHORTCUT : wideScore === undefined ? REASON.ABSENT :
    wideScore === null ? REASON.OPEN : REASON.SCORED

  return { ordinary, wide, reason, ordinaryScore: candidates.get(JSON.stringify(ordinary)), wideScore,
    ordinaryPreviews: budget.used, widePreviews: wideBudget.used }
}

export async function diagnoseBeam(directory: string) {
  const differences: Array<NonNullable<ReturnType<typeof inspect>> & {
    matchId: number; step: number; turn: number; owner: PlayerIndex; seed: number
    baseline: BattleResult; alternative: BattleResult
  }> = []
  let sampled = 0
  let matches = 0

  for await (const match of recordedMatches(directory)) {
    const trial = match.trial
    if (trial?.phase !== PHASE.VALIDATION || trial.search !== SEARCH_POLICY.COMBINED ||
      trial.opponentSearch !== SEARCH_POLICY.COMBINED || trial.previewLimit !== AI_SETTINGS.MAX_PREVIEWS ||
      Object.keys(trial.weights).length || trial.profile) continue
    const baseline = match.result
    if (!baseline) throw new Error(`Incomplete baseline match ${match.matchId}`)

    const turns = [...new Set(TURN_FRACTIONS.map(fraction => Math.max(1, Math.round(match.turns * fraction))))]
    matches++
    await verifyLog(directory, match.matchId, true, (state, entry) => {
      if (entry.owner !== trial.owner || state.phase !== BATTLE_PHASE.PLAYING || !turns.length || state.turn < turns[0]) return
      turns.shift()
      sampled++
      const comparison = inspect(state, entry.owner, entry.action)

      if (comparison) differences.push({ matchId: match.matchId, step: entry.step, turn: entry.turn, owner: entry.owner,
        seed: match.seed, ...comparison, baseline, alternative: alternativeResult(state, entry.owner, comparison.wide, entry.step) })
    })
  }
  if (!sampled) throw new Error('No matching beam-combined validation decisions in this run')

  const report = { directory, matches, sampled, ordinaryLimit: AI_SETTINGS.MAX_PREVIEWS, wideLimit: WIDE_LIMIT, differences }
  const path = join(directory, 'beam-diagnosis.json')

  writeFileSync(path, JSON.stringify(report, null, 2) + '\n')
  console.log(`${sampled}국면 · 선택 차이 ${differences.length} · ${path}`)
}
