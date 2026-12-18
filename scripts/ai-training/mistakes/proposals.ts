import { isDeepStrictEqual } from 'node:util'
import { BATTLE_EVENT } from '../../../src/constants/battle/events.ts'
import { BATTLE_ACTION as A, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { chooseDefaultAction, decisionBudget } from '../../../src/game/ai/gameplay.ts'
import { matchingActionGroup } from '../../../src/game/battle/actions.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleAction, BattleState } from '../../../src/game/battle/types.ts'
import { continueRollout } from '../policy/rollout.ts'
import { sourceKey } from '../policy/actions.ts'
import type { policyStrategy } from '../policy/strategy.ts'
import { PROOF, turnProof } from '../policy/turnProof.ts'
import { CATEGORY, blockedSummons, unmet, wasted, type Category } from './signals.ts'
import { ANALYZED } from './source.ts'

export type Policy = ReturnType<typeof policyStrategy>
export type Proposal = { alternative: BattleAction; proof?: BattleAction[]; line?: BattleAction[] }
export interface Position {
  state: BattleState
  chosen: BattleAction
  alternatives: BattleAction[]
  sequence: BattleAction[]
  policy: Policy
}
const MAX_TRIES = 5
const REPLY_TURNS = 2

// Execute the supplied prefix exactly. Do not repair illegal choices.
export function follow(start: BattleState, sequence: BattleAction[]) {
  let state = start
  for (const action of sequence) {
    if (state.result || state.turn !== start.turn || decisionOwner(state) !== ANALYZED ||
        !matchingActionGroup(state, ANALYZED, action)) return

    state = applyBattleAction(state, ANALYZED, action)
  }

  return state
}

function lethal({ state, chosen, alternatives }: Position): Proposal | undefined {
  const prove = turnProof(state)
  if (prove(chosen).status !== PROOF.LOSS) return
  const suggestion = chooseDefaultAction(state, ANALYZED, undefined, decisionBudget())
  const ordered = alternatives.slice().sort((a, b) =>
    Number(isDeepStrictEqual(b, suggestion)) - Number(isDeepStrictEqual(a, suggestion)))

  for (const alternative of ordered.slice(0, MAX_TRIES)) {
    const result = prove(alternative)
    if (result.status === PROOF.WIN) return { alternative, proof: result.line }
  }
}

function playUntilReply({ state, policy }: Position, action: BattleAction) {
  const next = applyBattleAction(state, ANALYZED, action)

  return continueRollout(next, policy, state.turn + REPLY_TURNS)
}

function survival(position: Position): Proposal | undefined {
  if (playUntilReply(position, position.chosen).result?.winner !== 1) return
  const beam = chooseDefaultAction(position.state, ANALYZED, undefined, decisionBudget())
  const seen = new Set<string>()
  const options = position.alternatives.slice().sort((a, b) =>
    Number(isDeepStrictEqual(b, beam)) - Number(isDeepStrictEqual(a, beam)))

  for (const alternative of options) {
    const key = alternative.type === A.ATTACK ? sourceKey(alternative) + '/' + alternative.target : sourceKey(alternative)
    if (seen.has(key)) continue
    seen.add(key)
    if (!playUntilReply(position, alternative).result) return { alternative }
    if (seen.size >= MAX_TRIES) break
  }
}

function trade({ state, chosen, alternatives }: Position): Proposal | undefined {
  if (chosen.type !== A.ATTACK) return
  const actual = applyBattleAction(state, ANALYZED, chosen)
  const units = (s: BattleState) => s.players.map(p => p.board.filter(Boolean).length)
  const [allies, enemies] = units(actual)
  for (const alternative of alternatives) {
    if (alternative.type !== A.ATTACK || alternative.target === HERO_TARGET) continue
    const after = applyBattleAction(state, ANALYZED, alternative)
    const [own, other] = units(after)
    if (own >= allies && other <= enemies && (own > allies || other < enemies)) return { alternative }
  }
}

function target({ state, chosen, alternatives }: Position): Proposal | undefined {
  const waste = wasted(state, chosen)
  const alternative = alternatives.find(a => sourceKey(a) === sourceKey(chosen) && a.type === chosen.type &&
    !(a.type === A.ATTACK && a.target === HERO_TARGET) && wasted(state, a) < waste)

  if (alternative) return { alternative }
}

function prepare({ state, chosen, alternatives }: Position, missing: typeof unmet): Proposal | undefined {
  for (const alternative of alternatives) {
    if (alternative.type === A.END_TURN || sourceKey(alternative) === sourceKey(chosen)) continue
    const next = applyBattleAction(state, ANALYZED, alternative)
    if (!next.result && next.turn === state.turn && !next.pendingChoice && !next.pendingSummon &&
        matchingActionGroup(next, ANALYZED, chosen) && missing(next, chosen) < missing(state, chosen)) {
      return { alternative }
    }
  }
}

function hand({ state, chosen, alternatives }: Position): Proposal | undefined {
  for (const alternative of alternatives) {
    const next = follow(state, [alternative, chosen])
    if (next && !next.history.slice(state.history.length).some(e => e.kind === BATTLE_EVENT.BURN && e.owner === ANALYZED)) {
      return { alternative }
    }
  }
}

function order({ state, sequence, alternatives }: Position): Proposal | undefined {
  const alternative = sequence.at(-1)
  if (!alternative || !alternatives.some(a => isDeepStrictEqual(a, alternative))) return
  const reordered = [alternative, ...sequence.slice(0, -1)]
  const before = follow(state, sequence)
  const after = follow(state, reordered)
  if (!before || !after || before.randomState !== state.randomState || after.randomState !== state.randomState) return
  const enemy = (s: BattleState) => s.players[1].health + s.players[1].board.reduce((n, u) => n + (u?.health ?? 0), 0)
  if (enemy(after) < enemy(before)) return { alternative, line: reordered }
}

function mana({ state, sequence, alternatives }: Position): Proposal | undefined {
  const remainder = sequence.slice(1)
  if (remainder.at(-1)?.type !== A.END_TURN || !alternatives.some(a => isDeepStrictEqual(a, remainder[0]))) return
  const earlier = follow(state, sequence.slice(0, -1))
  const later = follow(state, remainder.slice(0, -1))
  if (!earlier || !later || earlier.randomState !== later.randomState) return
  if (later.players[ANALYZED].hand.length > earlier.players[ANALYZED].hand.length) {
    return { alternative: remainder[0], line: remainder }
  }
}

export const PROPOSALS: Record<Category, (p: Position) => Proposal | undefined> = {
  [CATEGORY.LETHAL]: lethal,
  [CATEGORY.SURVIVAL]: survival,
  [CATEGORY.TRADE]: trade,
  [CATEGORY.ORDER]: order,
  [CATEGORY.MANA]: mana,
  [CATEGORY.HAND]: hand,
  [CATEGORY.BOARD]: p => prepare(p, blockedSummons),
  [CATEGORY.COMBO]: p => prepare(p, unmet),
  [CATEGORY.TARGET]: target,
}
