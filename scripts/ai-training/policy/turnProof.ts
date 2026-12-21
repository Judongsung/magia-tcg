import { isDeepStrictEqual } from 'node:util'
import { BATTLE_ACTION, BATTLE_RULES, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { TRIGGER } from '../../../src/constants/cards/effects.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { actionAt, actionGroupSize, battleActionGroups, matchingActionGroup } from '../../../src/game/battle/actions.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleAction, BattleCard, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'

const MAX_NODES = 128
export const PROOF = {
  WIN: 'win', LOSS: 'loss', LIMIT: 'limit', HIDDEN: 'hidden', CHOICE: 'choice', EMPTY: 'empty', MASKED: 'masked',
} as const

type Incomplete = Exclude<(typeof PROOF)[keyof typeof PROOF], typeof PROOF.WIN | typeof PROOF.LOSS>
type Result = { status: typeof PROOF.WIN; line: BattleAction[] } | { status: typeof PROOF.LOSS | Incomplete }

export function visible(state: BattleState, owner: PlayerIndex) {
  return state.players[1 - owner].board.every(unit => unit?.concealedCost === undefined)
}

function sameCards(left: BattleCard[], right: BattleCard[]) {
  return left.length === right.length && left.every((card, i) => card.instanceId === right[i].instanceId)
}

// Exclude branches whose result can depend on a hidden identity, draw order or a random roll.
export function stable(before: BattleState, after: BattleState, owner: PlayerIndex) {
  if (before.randomState !== after.randomState || !visible(after, owner)) return false
  if (!sameCards(before.players[owner].deck, after.players[owner].deck)) return false

  const enemy = before.players[1 - owner]
  const next = after.players[1 - owner]
  if (after.turn === before.turn) return sameCards(enemy.deck, next.deck) && sameCards(enemy.hand, next.hand)
  if (after.pendingChoice || after.pendingSummon) return false

  // The opponent's ordinary start-of-turn draw is allowed only without draw triggers.
  const cards = battleCards(before)
  if (enemy.deck.some(entry => cards.get(entry.cardId)?.effects?.some(effect => effect.trigger === TRIGGER.DRAW))) return false

  return next.deck.length >= enemy.deck.length - BATTLE_RULES.DRAWS_PER_TURN
}

export function verifyTurnWin(start: BattleState, line: readonly BattleAction[]) {
  const owner = start.active
  let state = start
  if (!visible(start, owner)) return false

  for (const action of line) {
    if (state.result || state.turn !== start.turn || decisionOwner(state) !== owner) return false
    if (!matchingActionGroup(state, owner, action)) return false
    const next = applyBattleAction(state, owner, action)
    if (!stable(state, next, owner)) return false
    state = next
  }

  return state.result?.winner === owner
}

function priority(action: BattleAction) {
  if (action.type === BATTLE_ACTION.ATTACK) return action.target === HERO_TARGET ? 0 : 1

  return action.type === BATTLE_ACTION.END_TURN ? 2 : 3
}

function search(start: BattleState, first: BattleAction, limit: number) {
  const owner = start.active
  let nodes = 0

  function visit(state: BattleState, action: BattleAction): Result {
    nodes++
    const next = applyBattleAction(state, owner, action)
    if (!stable(state, next, owner)) return { status: PROOF.HIDDEN }
    if (next.result) return next.result.winner === owner ? { status: PROOF.WIN, line: [action] } : { status: PROOF.LOSS }
    if (next.turn !== start.turn || next.active !== owner) return { status: PROOF.LOSS }
    if (decisionOwner(next) !== owner) return { status: PROOF.CHOICE }

    const actions: BattleAction[] = []
    let incomplete: Incomplete | undefined
    for (const group of battleActionGroups(next, owner, a => a.type !== BATTLE_ACTION.SURRENDER)) {
      const size = actionGroupSize(group)
      if (size > limit - nodes - actions.length) {
        incomplete = PROOF.LIMIT
        continue
      }
      for (let i = 0n; i < size; i++) actions.push(actionAt(group, i)!)
    }
    if (!actions.length) return { status: incomplete ?? PROOF.EMPTY }

    // A single witness establishes a win. Any unexplored sibling blocks a loss label.
    actions.sort((a, b) => priority(a) - priority(b))
    for (const candidate of actions) {
      if (nodes >= limit) return { status: PROOF.LIMIT }
      const child = visit(next, candidate)
      if (child.status === PROOF.WIN) return { status: PROOF.WIN, line: [action, ...child.line] }
      if (child.status !== PROOF.LOSS) incomplete = child.status
    }

    return { status: incomplete ?? PROOF.LOSS }
  }

  const result = visit(start, first)

  return { ...result, nodes }
}

// LOSS means no remaining win this turn in both checked positions, not defeat in the match.
export function turnProof(state: BattleState) {
  const owner = state.active
  const { view } = planningPosition(state, owner)

  return (action: BattleAction, hint?: BattleAction[], limit = MAX_NODES): Result & { nodes: number } => {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid search budget')
    if (!visible(state, owner) || !matchingActionGroup(view, owner, action)) return { status: PROOF.HIDDEN, nodes: 0 }
    if (hint && isDeepStrictEqual(action, hint[0]) && verifyTurnWin(state, hint) && verifyTurnWin(view, hint)) {
      return { status: PROOF.WIN, line: hint, nodes: 0 }
    }

    const actual = search(state, action, limit)
    if (actual.status === PROOF.WIN && !verifyTurnWin(view, actual.line)) return { status: PROOF.HIDDEN, nodes: actual.nodes }
    if (actual.status !== PROOF.LOSS) return actual
    const masked = search(view, action, limit)

    return { status: masked.status === PROOF.LOSS ? PROOF.LOSS : PROOF.MASKED, nodes: actual.nodes + masked.nodes }
  }
}
