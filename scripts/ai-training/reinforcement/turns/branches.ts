import { createHash } from 'node:crypto'
import { BATTLE_ACTION } from '../../../../src/constants/battle/rules.ts'
import { TRIGGER } from '../../../../src/constants/cards/effects.ts'
import { battleCards } from '../../../../src/game/battle/cards/cardCatalog.ts'
import { shuffle } from '../../../../src/game/battle/random.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { sourceKey, type Candidate } from '../../policy/actions.ts'
import { sampleWorld } from '../../policy/rollout.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import type { Position } from './positions.ts'

export const MAX_PATHS = 4
export const WORLDS = 2
const WORLD_SEED = 470625

export function turnWorld(position: Position, index: number) {
  const { state, exchangeable } = position
  const world = sampleWorld(state, deriveSeed(WORLD_SEED, state.seed, state.turn, position.step, index))
  const opponent = world.players[1 - state.active]
  if (world.players[state.active].opponentHandRevealed) return world

  const ids = new Set(exchangeable)
  const definitions = battleCards(state)
  const eligible = (c: BattleCard) => ids.has(c.instanceId) && Object.keys(c).length === 2 &&
    !definitions.get(c.cardId)!.effects.some(e => e.trigger === TRIGGER.DRAW)
  const pool = [...opponent.hand, ...opponent.deck].filter(eligible)
  shuffle(world, pool)
  const replace = (card: BattleCard) => eligible(card) ? pool.pop()! : card
  opponent.hand = opponent.hand.map(replace)
  opponent.deck = opponent.deck.map(replace)

  return world
}

// Compare pass and distinct sources before spending spare slots on alternative
// targets or placements. Rank using the masked pre-action policy only.
export function rootIndices(candidates: Candidate[], scores: number[]) {
  const order = candidates.map((_, i) => i).sort((a, b) => scores[b] - scores[a])
  const pass = order.find(i => candidates[i].action.type === BATTLE_ACTION.END_TURN)
  const selected = new Set<number>()
  if (pass !== undefined) selected.add(pass)
  const sources = new Set<string>()
  for (const i of order) {
    const key = sourceKey(candidates[i].action)
    if (!sources.has(key)) selected.add(i)
    sources.add(key)
  }

  return [...new Set([...selected, ...order])].slice(0, MAX_PATHS)
}

export function positionKey(state: BattleState) {
  const { history: _log, ...position } = state

  return createHash('sha256').update(JSON.stringify(position)).digest('hex')
}

export type Move = { owner: PlayerIndex; action: Candidate['action'] }

export function uniquePaths<T extends { ends: string[] }>(paths: T[]) {
  const seen = new Set<string>()

  return paths.filter(path => {
    const key = path.ends.join('/')
    if (seen.has(key)) return false
    seen.add(key)

    return true
  })
}
