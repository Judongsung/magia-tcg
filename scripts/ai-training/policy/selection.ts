import { BATTLE_ACTION, BATTLE_FIELD } from '../../../src/constants/battle/rules.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import type { BattleAction, BattlePlayer, BattleState } from '../../../src/game/battle/types.ts'
import { policyActions } from './actions.ts'
import type { policyScorer } from './strategy.ts'
import { PAIRED_SEEDS } from './rollout.ts'

const MIN_MANA = 4
const MAX_GAP = 14
const MAX_ACTIONS = 8
const MIN_ACTIONS = 4
const HEALTH_SHARE = 0.5
const MIN_MARGIN = 1 / PAIRED_SEEDS

// A cheap public-information filter, not a calibrated estimate of win probability.
function strength(player: BattlePlayer) {
  return player.health + player.hand.length + player.board.reduce((n, u) =>
    n + (u ? u.attack + u.health * HEALTH_SHARE : 0), 0)
}

export function competitive(state: BattleState) {
  if (state.players.some(p => p.maxMana < MIN_MANA)) return false
  const [a, b] = planningPosition(state, state.active).view.players

  return Math.abs(strength(a) - strength(b)) <= MAX_GAP
}

export function sourceKey(action: BattleAction) {
  if (action.type === BATTLE_ACTION.ATTACK) return [action.type, action.attackerId].join('/')
  if (BATTLE_FIELD.INSTANCE_ID in action) return [action.type, action.instanceId].join('/')

  return action.type
}

export function selectBranch(state: BattleState, recorded: BattleAction, score: ReturnType<typeof policyScorer>) {
  const owner = state.active
  const { candidates, selected } = policyActions(state, owner, recorded)
  if (selected < 0 || candidates.length < MIN_ACTIONS) return
  const { rows, scores } = score(state, owner, candidates)
  const width = rows.length / candidates.length
  const ranked = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
  const chosen = ranked[0]
  const sources = candidates.map(c => sourceKey(c.action))
  const row = (i: number) => rows.subarray(i * width, (i + 1) * width)
  const same = (a: number, b: number) => row(a).every((v, i) => v === rows[b * width + i])
  const strike = candidates[chosen].action
  if (same(chosen, selected) || (sources[selected] === sources[chosen] && strike.type !== BATTLE_ACTION.ATTACK)) return

  const indices = [selected, chosen]
  const add = (i: number) => {
    if (indices.length < MAX_ACTIONS && !indices.some(j => same(i, j))) indices.push(i)
  }
  // First spread across cards, powers and attackers. Then include distinct combat targets.
  for (const i of ranked) {
    if (!indices.some(j => sources[j] === sources[i])) add(i)
  }
  for (const i of ranked) {
    if (candidates[i].action.type === BATTLE_ACTION.ATTACK) add(i)
  }
  if (indices.length < MIN_ACTIONS) return

  return {
    indices, actions: indices.map(i => candidates[i].action), features: indices.map(i => [...row(i)]),
    groups: sources.map(source => sources.indexOf(source)),
  }
}

export function promising(initial: number[][]) {
  const totals = initial[0].map((_, i) => initial.reduce((n, row) => n + row[i], 0))

  return Math.max(...totals) - Math.min(...totals) >= MIN_MARGIN * initial.length
}

export function confirmedPairs(initial: number[][], fresh: number[][]) {
  const result: [number, number][] = []
  const difference = (rows: number[][], i: number, j: number) => rows.reduce((n, row) => n + row[i] - row[j], 0) / rows.length

  for (let i = 0; i < initial[0].length; i++) {
    for (let j = i + 1; j < initial[0].length; j++) {
      const first = difference(initial, i, j)
      if (Math.abs(first) < MIN_MARGIN) continue
      const second = difference(fresh, i, j)
      if (Math.sign(first) * second >= MIN_MARGIN) result.push([i, j])
    }
  }

  return result
}
