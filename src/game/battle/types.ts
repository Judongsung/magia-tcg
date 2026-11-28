import type { BATTLE_ACTION, BATTLE_PHASE } from '../../constants/battle.ts'

export type PlayerIndex = 0 | 1
export type AttackTarget = number | 'hero'

export interface BattleCard {
  instanceId: number
  cardId: string
}

export interface BattleUnit extends BattleCard {
  attack: number
  health: number
  tags: string[]
  summonedTurn: number
  attacked: boolean
}

export interface BattlePlayer {
  deckId: string
  heroId: string
  maxHealth: number
  health: number
  mana: number
  maxMana: number
  fatigue: number
  mulliganDone: boolean
  deck: BattleCard[]
  hand: BattleCard[]
  board: (BattleUnit | null)[]
  graveyard: BattleCard[]
}

export interface BattleState {
  phase: (typeof BATTLE_PHASE)[keyof typeof BATTLE_PHASE]
  turn: number
  active: PlayerIndex
  startingPlayer: PlayerIndex
  seed: number
  randomState: number
  nextInstanceId: number
  players: [BattlePlayer, BattlePlayer]
  result: { winner: PlayerIndex | null; reason: 'hero-defeated' | 'fatigue' | 'surrender' | 'turn-limit' } | null
}

export type BattleAction =
  | { type: typeof BATTLE_ACTION.MULLIGAN; replace: number[] }
  | { type: typeof BATTLE_ACTION.SUMMON; instanceId: number; slot: number }
  | { type: typeof BATTLE_ACTION.MANA_TOKEN; instanceId: number }
  | { type: typeof BATTLE_ACTION.ATTACK; attackerId: number; target: AttackTarget }
  | { type: typeof BATTLE_ACTION.END_TURN }
  | { type: typeof BATTLE_ACTION.SURRENDER }
