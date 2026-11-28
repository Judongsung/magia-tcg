import type { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, HERO_TARGET } from '../../constants/battle.ts'
import type { TRIGGER } from '../../constants/effects.ts'
import type { CardEffect } from '../cards/definition.ts'

export type PlayerIndex = 0 | 1
export type AttackTarget = number | typeof HERO_TARGET
export type EffectSelections = Record<string, string | number>
export type EffectTrigger = (typeof TRIGGER)[keyof typeof TRIGGER]

export interface TriggerContext {
  hostId?: number
  eventSourceId?: number
  branchTarget?: number | string
}

export interface TriggerStep {
  kind: 'trigger'
  effects?: CardEffect[]
  path?: string
  owner: PlayerIndex
  source: BattleCard
  trigger: EffectTrigger
  context?: TriggerContext
}

export type ResolutionStep =
  | TriggerStep
  | { kind: 'turn'; owner: PlayerIndex; phase: 'start' | 'draw' | 'end' | 'poison' | 'forced' | 'return' }
  | { kind: 'after-attack'; owner: PlayerIndex; attackerId: number; killed: boolean }
  | { kind: 'blast'; owner: PlayerIndex; amount: number; damageSource?: BattleLogSubject }
  | { kind: 'roll'; owner: PlayerIndex; source: BattleCard; effect: CardEffect; count: number }
  | { kind: 'replace'; pending: PendingSummon; slot: number }
  | { kind: 'deaths' }
  | {
    kind: 'effect'
    context?: TriggerContext
    targetIds?: (number | string)[]
    secondaryIds?: (number | string)[]
    owner: PlayerIndex
    source: BattleCard
    effect: CardEffect
    choices: EffectSelections
    path: string
    trigger: EffectTrigger
  }

export interface PendingSummon {
  source?: BattleLogSubject
  controller: PlayerIndex
  boardOwner: PlayerIndex
  cardId: string
  entry?: BattleCard
  replace?: boolean
  transform?: CardEffect['summonTransform']
  remaining: number
  placedSlots: number[]
}

export interface BattleStatus {
  stacks: number
  duration: number | null
  applier: PlayerIndex
  sourceId: number
}

export type StatusStore = Record<string, BattleStatus>

export interface BattleCard {
  statuses?: StatusStore
  nextUseCostReduction?: number
  nextUseMinimumCost?: number
  lastSlot?: number
  returnTurn?: number
  heroAttackCount?: number
  extraAttackTurn?: number
  beatTurn?: number
  beatUses?: number
  instanceId: number
  cardId: string
  costAdjustment?: number
  minimumCost?: number
}

export interface BattleUnit extends BattleCard {
  attack: number
  health: number
  maxHealth: number
  equipment?: BattleCard[]
  links?: number[]
  tags: string[]
  summonedTurn: number
  attacked: boolean
  attackReady?: boolean
  absorbedAttack?: number
  absorbedHealth?: number
  intrinsicTags?: string[]
  auraTags?: string[]
  lastDamagedBy?: { owner: PlayerIndex; instanceId: number }
  suppressIntrinsicAuras?: boolean
  equipmentBonusUsed?: boolean
  derivedAttack?: number
  derivedHealth?: number
  permanentTags?: string[]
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
  stats: Record<string, number>
  summonedByCard: Record<string, number>
  statuses: StatusStore
  powerUsed: boolean
  exile: BattleCard[]
  project: (BattleCard & { progress: number; baseline: number; completed: boolean; members?: string[]; techTurn?: number }) | null
  usedSummonKeys: string[]
  deck: BattleCard[]
  hand: BattleCard[]
  board: (BattleUnit | null)[]
  graveyard: BattleCard[]
}

export type BattleLogEvent =
  | { kind: 'turn' | 'draw' | 'burn' | 'sample' }
  | { kind: 'poison' | 'connect' | 'disconnect' | 'linkSpread' | 'exile' | 'projectProgress' | 'projectComplete' }
  | { kind: 'shield' | 'repair'; amount: number }
  | { kind: 'play' | 'summon' | 'death'; cardId: string }
  | { kind: 'power'; heroId: string }
  | { kind: 'unitDamage'; instanceId: number; cardId: string; amount: number; poison?: boolean }
  | { kind: 'attack'; attackerId: number; attackPower: number; target: AttackTarget; cardId: string; defenderId?: string }
  | { kind: 'heroDamage'; amount: number; lethal: boolean; poison?: boolean }
  | { kind: 'fatigue' | 'heroHeal'; amount: number }
  | { kind: 'result'; winner: PlayerIndex | null }

export interface BattleLogSubject {
  type: 'card' | 'hero' | 'power'
  id: string
  owner: PlayerIndex
}

export interface BattleLogDetails {
  source?: BattleLogSubject
  targets?: BattleLogSubject[]
}

export type BattleLogEntry = BattleLogEvent & BattleLogDetails & { turn: number; owner: PlayerIndex }

export interface BattleState {
  deferOpponentChoices?: boolean
  history: BattleLogEntry[]
  phase: (typeof BATTLE_PHASE)[keyof typeof BATTLE_PHASE]
  turn: number
  active: PlayerIndex
  startingPlayer: PlayerIndex
  seed: number
  randomState: number
  nextInstanceId: number
  players: [BattlePlayer, BattlePlayer]
  pendingSummon: PendingSummon | null
  pendingChoice: {
    owner: PlayerIndex
    step: ResolutionStep
    options: EffectSelections[]
    committedPlay?: { choices: EffectSelections; historyIndex: number }
  } | null
  events: ResolutionStep[]
  actionSteps: ResolutionStep[]
  result: { winner: PlayerIndex | null; reason: (typeof BATTLE_END_REASON)[keyof typeof BATTLE_END_REASON] } | null
}

export type BattleAction =
  | { type: typeof BATTLE_ACTION.MULLIGAN; replace: number[] }
  | { type: typeof BATTLE_ACTION.SUMMON; instanceId: number; slot: number; choices?: EffectSelections }
  | { type: typeof BATTLE_ACTION.CAST; instanceId: number; choices?: EffectSelections }
  | { type: typeof BATTLE_ACTION.PLACE_SUMMON; slot: number }
  | { type: typeof BATTLE_ACTION.SELECT_EFFECT; choices: EffectSelections }
  | { type: typeof BATTLE_ACTION.EQUIP | typeof BATTLE_ACTION.PROJECT; instanceId: number; choices?: EffectSelections }
  | { type: typeof BATTLE_ACTION.POWER; choices?: EffectSelections }
  | { type: typeof BATTLE_ACTION.MANA_TOKEN; instanceId: number }
  | { type: typeof BATTLE_ACTION.ATTACK; attackerId: number; target: AttackTarget }
  | { type: typeof BATTLE_ACTION.END_TURN }
  | { type: typeof BATTLE_ACTION.SURRENDER }
