import { isDeepStrictEqual } from 'node:util'
import { DIFFICULTY_PREVIEWS } from '../../../src/constants/battle/ai.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { TAUNT_FINISH_BEAM, type BeamPolicy } from '../../../src/game/ai/strategies/beam/config.ts'
import { chooseBeamAction } from '../../../src/game/ai/strategies/beam/index.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import { MAX_ACTIONS } from '../matches/match.ts'
import { winningPositions } from './winningPositions.ts'

const REPEATS = 5

function play(start: BattleState, policy: BeamPolicy, limit: number) {
  let state = start
  const actions = []
  const elapsed: number[] = []
  const metrics = { candidatesEvaluated: 0, candidatesClipped: 0, tauntSkipped: 0 }

  while (!state.result && state.turn === start.turn) {
    const owner = decisionOwner(state)
    const before = performance.now()
    const action = chooseBeamAction(state, owner, undefined, { used: 0, limit },
      owner === start.active ? policy : TAUNT_FINISH_BEAM, undefined, metrics)
    elapsed.push(performance.now() - before)
    if (!action || actions.length >= MAX_ACTIONS) throw new Error('Incomplete study turn')

    actions.push(action)
    state = applyBattleAction(state, owner, action)
  }

  return { won: state.result?.winner === start.active, actions, elapsed, metrics }
}

function distribution(times: number[]) {
  const ordered = [...times].sort((a, b) => a - b)
  const at = (fraction: number) => Number(ordered[Math.ceil(ordered.length * fraction) - 1].toFixed(3))

  return { medianMs: at(.5), p95Ms: at(.95) }
}

const RESERVE_FLAG = '--reserve'
const TAUNT_PREVIEWS = 8
const args = process.argv.slice(2)
const reserve = args[0] === RESERVE_FLAG
const positions = winningPositions(reserve ? args.slice(1) : args)
const policies = [TAUNT_FINISH_BEAM, { ...TAUNT_FINISH_BEAM, ...(reserve ? { tauntReserve: TAUNT_PREVIEWS } : { preserveCandidateOrder: true }) }]
for (const limit of Object.values(DIFFICULTY_PREVIEWS)) {
  const rows = policies.map(() => ({ wins: 0, candidatesEvaluated: 0, candidatesClipped: 0, tauntSkipped: 0, times: [] as number[] }))
  let gained = 0
  let lost = 0
  let ordinaryWinsLost = 0
  let changed = 0

  for (const [index, example] of positions.entries()) {
    const first = policies.map(policy => play(example.state, policy, limit))
    gained += Number(first[1].won && !first[0].won)
    lost += Number(first[0].won && !first[1].won)
    if (first[0].won && !first[1].won && play(example.state, { ...TAUNT_FINISH_BEAM, tauntFinish: false }, limit).won) ordinaryWinsLost++
    changed += Number(!isDeepStrictEqual(first[0].actions[0], first[1].actions[0]))
    for (const [i, result] of first.entries()) {
      rows[i].wins += Number(result.won)
      rows[i].candidatesEvaluated += result.metrics.candidatesEvaluated
      rows[i].candidatesClipped += result.metrics.candidatesClipped
      rows[i].tauntSkipped += result.metrics.tauntSkipped
    }
    for (let repeat = 0; repeat < REPEATS; repeat++) {
      for (const i of (index + repeat) % 2 ? [0, 1] : [1, 0]) {
        const result = play(example.state, policies[i], limit)
        if (!isDeepStrictEqual(result.actions, first[i].actions)) throw new Error('Unstable study replay')
        rows[i].times.push(...result.elapsed)
      }
    }
  }
  console.log(JSON.stringify({ limit, positions: positions.length, gained, lost, ordinaryWinsLost, changed,
    rows: rows.map(({ times, ...row }) => ({ ...row, ...distribution(times) })) }))
}
