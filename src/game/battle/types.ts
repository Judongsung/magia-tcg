import type { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, HERO_TARGET } from '../../constants/battle.ts'
import type { TRIGGER } from '../../constants/effects.ts'
import type { CardEffect } from '../cards/definition.ts'

export type PlayerIndex = 0 | 1
export type AttackTarget = number | typeof HERO_TARGET
export type EffectSelections = Record<string, string | number>
export type EffectTrigger = (typeof TRIGGER)[keyof typeof TRIGGER]

export interface PlannedUnit {
  instanceId: number
  damaged: boolean
}

export type ResolutionStep =
  | { kind: 'deaths' }
  | {
    kind: 'effect'
    owner: PlayerIndex
    source: BattleCard
    effect: CardEffect
    choices: EffectSelections
    path: string
    trigger: EffectTrigger
    plannedUnits?: PlannedUnit[]
  }

export interface PendingSummon {
  controller: PlayerIndex
  boardOwner: PlayerIndex
  cardId: string
  remaining: number
  placedSlots: number[]
}

export interface BattleCard {
  instanceId: number
  cardId: string
  costAdjustment?: number
  minimumCost?: number
}

export interface BattleUnit extends BattleCard {
  attack: number
  health: number
  maxHealth: number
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
  repairsPerformed: number
  mulliganDone: boolean
  opponentHandRevealed: boolean
  usedSummonKeys: string[]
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
  pendingSummon: PendingSummon | null
  events: ResolutionStep[]
  actionSteps: ResolutionStep[]
  result: { winner: PlayerIndex | null; reason: (typeof BATTLE_END_REASON)[keyof typeof BATTLE_END_REASON] } | null
}

export type BattleAction =
  | { type: typeof BATTLE_ACTION.MULLIGAN; replace: number[] }
  | { type: typeof BATTLE_ACTION.SUMMON; instanceId: number; slot: number; choices?: EffectSelections }
  | { type: typeof BATTLE_ACTION.CAST; instanceId: number; choices?: EffectSelections }
  | { type: typeof BATTLE_ACTION.PLACE_SUMMON; slot: number }
  | { type: typeof BATTLE_ACTION.MANA_TOKEN; instanceId: number }
  | { type: typeof BATTLE_ACTION.ATTACK; attackerId: number; target: AttackTarget }
  | { type: typeof BATTLE_ACTION.END_TURN }
  | { type: typeof BATTLE_ACTION.SURRENDER }
