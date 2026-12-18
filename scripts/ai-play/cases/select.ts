import { BATTLE_ACTION } from '../../../src/constants/battle/rules.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { policyActions, sourceKey } from '../../ai-training/policy/actions.ts'
import { POLICY_COLUMNS } from '../../ai-training/policy/features.ts'
import type { policyScorer } from '../../ai-training/policy/strategy.ts'

export const MODE = { MIXED: 'mixed', LETHAL: 'lethal', NEAR_LETHAL: 'near-lethal' } as const
type Mode = typeof MODE[keyof typeof MODE]
export const GROUP = {
  DISAGREE: 'disagree', UNCERTAIN: 'uncertain', RARE: 'rare', COMBO: 'combo', RANDOM: 'random',
  LETHAL: MODE.LETHAL, NEAR_LETHAL: MODE.NEAR_LETHAL,
} as const
type Group = typeof GROUP[keyof typeof GROUP]
const QUOTAS = [
  [GROUP.RARE, 25], [GROUP.COMBO, 20], [GROUP.DISAGREE, 25], [GROUP.UNCERTAIN, 20], [GROUP.RANDOM, 10],
] as const
const EFFECT_PREFIX = 'active.'
const SIGNALS = ['discard.return', 'discard.summon', 'discard.buffAttack', 'discard.create', 'randomTags', 'temporaryGains']
const EFFECTS = POLICY_COLUMNS.flatMap((name, i) => name.startsWith(EFFECT_PREFIX) || SIGNALS.includes(name) ? [i] : [])
const COMBOS = ['newImmediate', 'newCostPair', 'discard.totalAttack'].map(name => POLICY_COLUMNS.indexOf(name))
const ATTACKERS = POLICY_COLUMNS.indexOf('attackers')
const BUFF = POLICY_COLUMNS.indexOf('buffAttack')

export interface Position {
  game: string
  step: number
  deck: string
}

export interface Candidate extends Position {
  priority: number
  group: Group
}

// A round takes at most one example per deck. A game may compete for several quotas but can only win one.
export function balanced(candidates: Candidate[], count: number, mode: Mode) {
  const chosen = new Map<string, Candidate>()
  const usage = new Map<string, number>()
  const take = (group: Group, target: number) => {
    const pool = candidates.filter(c => c.group === group).sort((a, b) => b.priority - a.priority)
    for (let i = 0; i < target; i++) {
      let best: Candidate | undefined
      for (const row of pool) {
        if (chosen.has(row.game)) continue
        if (!best || (usage.get(row.deck) ?? 0) < (usage.get(best.deck) ?? 0)) best = row
      }
      if (!best) break
      chosen.set(best.game, best)
      usage.set(best.deck, (usage.get(best.deck) ?? 0) + 1)
    }
  }

  if (mode !== MODE.MIXED) take(mode, count)
  else {
    for (const [group, share] of QUOTAS) take(group, Math.floor(count * share / 100))
    take(GROUP.RANDOM, count - chosen.size)
  }

  return [...chosen.values()]
}

// Keep one choice per category per game. Rank scarce effects by the number of games offering them.
export function mixedSelector(score: ReturnType<typeof policyScorer>, random: () => number) {
  const frequency = new Map<number, number>()
  const pool: Candidate[] = []
  const rare: { position: Position; column: number; tie: number }[] = []
  const best = new Map<Group, Candidate>()
  const byEffect = new Map<number, Position>()

  function observe(position: Position, state: BattleState, recorded: BattleAction) {
    const { candidates, selected } = policyActions(state, state.active, recorded)
    if (candidates.length < 2) return
    const keys = candidates.map(({ action }) => sourceKey(action))
    if (new Set(keys).size < 2) return
    const { rows, scores } = score(state, state.active, candidates)
    const top = scores.indexOf(Math.max(...scores))
    const other = Math.max(...scores.filter((_, i) => keys[i] !== keys[top]))
    const consider = (group: Group, priority: number) => {
      if (!best.has(group) || best.get(group)!.priority < priority) best.set(group, { ...position, group, priority })
    }

    consider(GROUP.RANDOM, random())
    consider(GROUP.UNCERTAIN, other - scores[top])
    if (selected >= 0 && (keys[top] !== keys[selected] || (recorded.type === BATTLE_ACTION.ATTACK && selected !== top))) {
      consider(GROUP.DISAGREE, scores[top] - scores[selected])
    }

    for (let start = 0; start < rows.length; start += POLICY_COLUMNS.length) {
      for (const column of EFFECTS) {
        if (rows[start + column] <= 0) continue
        if (!byEffect.has(column)) byEffect.set(column, position)
      }
      if (COMBOS.some(i => rows[start + i] > 0) || (rows[start + ATTACKERS] && rows[start + BUFF] > 0)) {
        consider(GROUP.COMBO, random())
      }
    }
  }

  function finishGame() {
    pool.push(...best.values())
    best.clear()
    for (const [column, position] of byEffect) {
      frequency.set(column, (frequency.get(column) ?? 0) + 1)
      rare.push({ position, column, tie: random() })
    }
    byEffect.clear()
  }

  function select(count: number) {
    for (const { position, column, tie } of rare) {
      pool.push({ ...position, group: GROUP.RARE, priority: tie - frequency.get(column)! })
    }

    return balanced(pool, count, MODE.MIXED)
  }

  return { observe, finishGame, select }
}
