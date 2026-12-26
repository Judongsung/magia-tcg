import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { BATTLE_ACTION as ACTION, BATTLE_FIELD, HERO_TARGET } from '../../src/constants/battle/rules.ts'
import { replayMatch, type ActionRecord } from '../ai-simulation/matches/match.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../src/game/battle/types.ts'
import { observeWinningTurn, type TacticalCase } from '../ai-simulation/pattern/tactics.ts'
import { points, type Game, type Pair } from './input.ts'
import { actionKind, decisionContext } from './position.ts'

export function divergence(a: Game, b: Game) {
  const owner = a.match.trial?.owner
  assert.ok(owner !== undefined && owner === b.match.trial?.owner)
  assert.deepEqual(a.match.deckIds, b.match.deckIds)
  assert.equal(a.match.startingPlayer, b.match.startingPlayer)
  assert.equal(a.match.seed, b.match.seed)
  for (let i = 0; i < Math.min(a.actions.length, b.actions.length); i++) {
    const x = a.actions[i], y = b.actions[i]
    assert.ok(x.owner === y.owner && x.step === y.step && x.turn === y.turn, 'Inconsistent shared prefix')
    if (isDeepStrictEqual(x.action, y.action)) continue
    assert.equal(x.owner, owner, 'Opponent diverged before the tested policy')

    return { step: x.step, turn: x.turn, owner, a: x.action, b: y.action }
  }
  assert.equal(a.actions.length, b.actions.length, 'Truncated trajectory')
  assert.equal(a.match.stateHash, b.match.stateHash, 'Identical actions have different results')
  assert.equal(points(a), points(b))

  return null
}

export function behavior(game: Game) {
  const actions = game.actions.filter(a => a.owner === game.match.trial!.owner)
  const types: Record<string, number> = {}
  let face = 0
  for (const { action } of actions) {
    types[action.type] = (types[action.type] ?? 0) + 1
    if (action.type === ACTION.ATTACK && action.target === HERO_TARGET) face++
  }

  return { types, face, ends: 0, mana: 0, hand: 0 }
}

function describe(state: BattleState, owner: PlayerIndex, action: BattleAction) {
  const player = state.players[owner]
  if (BATTLE_FIELD.INSTANCE_ID in action) return player.hand.find(c => c.instanceId === action.instanceId)?.cardId
  if (action.type === ACTION.ATTACK) return player.board.find(c => c?.instanceId === action.attackerId)?.cardId
}

export function inspect(pair: Pair) {
  const { before, after, decks, opponent, tier } = pair
  const old = points(before), current = points(after)
  const split = divergence(before, after)
  const owner = before.match.trial!.owner
  const { seed, startingPlayer, deckIds } = before.match
  const id = { opponent, tier, seed, startingPlayer, deckIds, owner }
  const a = behavior(before), b = behavior(after)
  let position: BattleState | undefined
  let firstBoundary: BattleState | undefined
  let rejoined: boolean | null = null
  let previousWin: TacticalCase | undefined
  const witness = observeWinningTurn(owner, example => { previousWin = example })

  function replay(game: Game, stats: typeof a, original: boolean) {
    replayMatch(decks, game.match, game.actions, false, (state, entry: ActionRecord, next) => {
      if (original) witness(state, entry, next)
      if (original && entry.step === split?.step) position = { ...state, history: [] }
      if (entry.turn === split?.turn && (next.turn !== entry.turn || next.result)) {
        // Different action orders can reach the same state. Retain RNG, zones and pending effects.
        const boundary = { ...next, history: [] }
        if (original) firstBoundary = boundary
        else if (firstBoundary) rejoined = isDeepStrictEqual(firstBoundary, boundary)
      }
      if (entry.owner !== owner || entry.action.type !== ACTION.END_TURN) return
      stats.ends++
      stats.mana += state.players[owner].mana
      stats.hand += state.players[owner].hand.length
    })
  }
  replay(before, a, true)
  replay(after, b, false)
  const branch = split && position ? {
    ...split, cardA: describe(position, owner, split.a), cardB: describe(position, owner, split.b),
    context: decisionContext(position, owner), kindA: actionKind(split.a), kindB: actionKind(split.b), rejoined,
    health: position.players.map(p => p.health), mana: position.players[owner].mana,
  } : null
  assert.equal(!!branch, !!split)

  return { row: { ...id, before: old, after: current, a, b, branch }, position, previousWin }
}

export type MatchAnalysis = ReturnType<typeof inspect>['row']
export type Branch = NonNullable<MatchAnalysis['branch']>
