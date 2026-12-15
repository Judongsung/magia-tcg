import type { ValueModifier } from '../cards/valueModifier.ts'
import { LOG_SUBJECT } from '../../constants/battle/events.ts'
import type { BattleHooks } from './hooks.ts'
import type { RESOLUTION_STEP, TURN_STEP, BATTLE_EVENT } from '../../constants/battle/events.ts'
import type { BATTLE_ACTION, BATTLE_END_REASON, BATTLE_PHASE, HERO_TARGET, PLAYER_INDICES } from '../../constants/battle/rules.ts'
import type { TRIGGER } from '../../constants/cards/effects.ts'
import type { CardDefinition, CardEffect, CostModifier, StatBonus, SummonTransform } from '../cards/definition.ts'
import type { ChoicePlan } from './resolution/choicePlan.ts'

export type PlayerIndex = (typeof PLAYER_INDICES)[number]
export type AttackTarget = number | typeof HERO_TARGET
export type CaptureBattleCheckpoint = (snapshot: BattleState, drawnInstanceId?: number) => void
export type EffectSelections = Record<string, string | number>
export type EffectTrigger = (typeof TRIGGER)[keyof typeof TRIGGER]

export type EffectCard = Pick<BattleCard, 'instanceId' | 'cardId'> & { owner: PlayerIndex }
export type DrawResult =
  | ({ kind: typeof BATTLE_EVENT.DRAW | typeof BATTLE_EVENT.BURN } & EffectCard)
  | { kind: typeof BATTLE_EVENT.FATIGUE; owner: PlayerIndex }

export type EffectResults = (EffectResult | undefined)[]

export interface EffectResult {
  type: CardEffect['type']
  path: string
  draws?: DrawResult[]
  damageDealt?: number
  healed?: number
  healthLost?: number
  handCardCount?: number
  manaSpent?: number
  consumedCount?: number
  delayedReturnCount?: number
  movedCards?: EffectCard[]
  createdCards?: EffectCard[]
  targets?: (string | number)[]
  priorStatuses?: string[]
  sacrificedAttack?: number
  sacrificedHealth?: number
  sacrificedCount?: number
  destroyedUnits?: EffectCard[]
  summonedUnits?: EffectCard[]
}

export interface TriggerContext {
  results?: EffectResults
  repeatBudget?: { remaining: number }
  repeatProgress?: { current: number; total: number }
  sourceOwner?: PlayerIndex
  hostId?: number
  facingId?: number
  eventSourceId?: number
  branchTarget?: number | string
  searchedCardIds?: number[]
  nextMoveIndex?: number
  handAtEvent?: number[]
}

export interface TriggerStep {
  historyIndex?: number
  kind: typeof RESOLUTION_STEP.TRIGGER
  candidates?: { rule: CardEffect; index: number }[]
  effects?: CardEffect[]
  path?: string
  owner: PlayerIndex
  source: BattleCard
  trigger: EffectTrigger
  context?: TriggerContext
}

export interface SacrificeRequest {
  offerings: (StatBonus & { instanceId: number })[]
}

export interface PendingSacrifice extends SacrificeRequest {
  next: TriggerStep & { path: string }
  result: EffectResult
  logSource: BattleLogSubject
}

export type ResolutionStep =
  | TriggerStep
  | { kind: typeof RESOLUTION_STEP.REPEAT; body: TriggerStep; effect: CardEffect; remaining: number; total: number; previous?: EffectResults }
  | { kind: typeof RESOLUTION_STEP.TURN; owner: PlayerIndex; phase: (typeof TURN_STEP)[keyof typeof TURN_STEP] }
  | {
    kind: typeof RESOLUTION_STEP.RAMPAGE_ATTACK
    owner: PlayerIndex
    attackerId: number
    lastAttack?: { position: string; targetId: number; unchangedTargets: number[] }
  }
  | {
    kind: typeof RESOLUTION_STEP.COMBAT_DAMAGE
    owner: PlayerIndex
    defenderOwner?: PlayerIndex
    attackerId: number
    target: AttackTarget
    attackBonus: number
    historyIndex: number
  }
  | {
    kind: typeof RESOLUTION_STEP.AFTER_ATTACK
    owner: PlayerIndex
    attackerId: number
    attackerCardId: string
    killed: boolean
    defender?: { owner: PlayerIndex } & BattleCard
  }
  | { kind: typeof RESOLUTION_STEP.BLAST; owner: PlayerIndex; amount: number; applier?: PlayerIndex; damageSource?: BattleLogSubject }
  | { kind: typeof RESOLUTION_STEP.ROLL; owner: PlayerIndex; source: BattleCard; effect: CardEffect; count: number; context?: TriggerContext }
  | { kind: typeof RESOLUTION_STEP.REPLACE; pending: PendingSummon; slot: number }
  | { kind: typeof RESOLUTION_STEP.ADVANCE_PROJECT; owner: PlayerIndex; instanceId: number; nextProjectId: string }
  | { kind: typeof RESOLUTION_STEP.DEATHS; destroyed?: EffectResult; sacrifice?: PendingSacrifice }
  | {
    kind: typeof RESOLUTION_STEP.VICTORY_REQUEST
    owner: PlayerIndex
    cardId: string
  }
  | {
    kind: typeof RESOLUTION_STEP.EFFECT
    resultIndex?: number
    context?: TriggerContext
    historyIndex?: number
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
  result?: EffectResult
  source?: BattleLogSubject
  statSource?: EffectSource
  controller: PlayerIndex
  boardOwner: PlayerIndex
  cardId: string
  entry?: BattleCard
  replace?: boolean
  autoPlace?: boolean
  transform?: SummonTransform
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

export interface EffectSource {
  cardId: string
  instanceId: number
  owner: PlayerIndex
  effectPath: string
  concealed?: boolean
}

export interface StatModifier extends StatBonus {
  source?: EffectSource
  remainingTurns?: number
}

export interface BattleCard {
  discardAtTurnEnd?: boolean
  handCostReduction?: number
  statModifiers?: StatModifier[]
  concealedCost?: number
  statuses?: StatusStore
  nextUseCostReduction?: number
  nextUseMinimumCost?: number
  lastSlot?: number
  returnTurn?: number
  heroAttackCount?: number
  extraAttackTurn?: number
  triggerUses?: Record<number, { turn: number; count: number }>
  instanceId: number
  cardId: string
  costAdjustment?: number
  minimumCost?: number
}

export interface BattleUnit extends BattleCard {
  damageTaken?: number
  baseStats?: StatBonus
  attack: number
  health: number
  maxHealth: number
  occupiesWholeBoard?: true
  equipment?: BattleCard[]
  links?: number[]
  attackProtectorId?: number
  tags: string[]
  summonedTurn: number
  attacked: boolean
  attackReady?: boolean
  absorbedAttack?: number
  absorbedHealth?: number
  intrinsicTags?: string[]
  auraTags?: string[]
  lastDamagedBy?: { owner: PlayerIndex; instanceId: number; lethalAttack?: boolean; lethalCombat?: boolean; exileOnDeath?: boolean }
  suppressIntrinsicAuras?: boolean
  equipmentBonusUsed?: boolean
  damageReduction?: number
  derivedAttack?: number
  derivedHealth?: number
  permanentTags?: string[]
}

export interface BattleProject extends BattleCard {
  progress: number
  baseline: number
  completed: boolean
  members?: string[]
  techTurn?: number
}

export interface BattlePlayer {
  armorReserve?: StatModifier[]
  triggerUses?: BattleUnit['triggerUses']
  turnReactions?: TriggerStep[]
  nextTurnStartEffects?: TriggerStep[]
  deckId: string
  strategyId?: string
  heroId: string
  maxHealth: number
  health: number
  mana: number
  maxMana: number
  fatigue: number
  damagePreventedTurn?: number
  repairsPerformed: number
  mulliganDone: boolean
  opponentHandRevealed: boolean
  stats: Record<string, number>
  summonedByCard: Record<string, number>
  statuses: StatusStore
  powerUsed: boolean
  exile: BattleCard[]
  project: BattleProject | null
  usedSummonKeys: string[]
  deck: BattleCard[]
  hand: BattleCard[]
  board: (BattleUnit | null)[]
  graveyard: BattleCard[]
}

export type BattleLogEvent =
  | { kind: typeof BATTLE_EVENT.TURN | typeof BATTLE_EVENT.DRAW | typeof BATTLE_EVENT.BURN | typeof BATTLE_EVENT.SAMPLE }
  | {
    kind:
      | typeof BATTLE_EVENT.POISON
      | typeof BATTLE_EVENT.CONNECT
      | typeof BATTLE_EVENT.DISCONNECT
      | typeof BATTLE_EVENT.LINK_SPREAD
      | typeof BATTLE_EVENT.EXILE
      | typeof BATTLE_EVENT.PROJECT_PROGRESS
      | typeof BATTLE_EVENT.PROJECT_COMPLETE
  }
  | { kind: typeof BATTLE_EVENT.SHIELD | typeof BATTLE_EVENT.REPAIR | typeof BATTLE_EVENT.HERO_DAMAGE_PREVENTED; amount: number }
  | { kind: typeof BATTLE_EVENT.PLAY | typeof BATTLE_EVENT.SUMMON | typeof BATTLE_EVENT.DEATH; cardId: string }
  | { kind: typeof BATTLE_EVENT.CREATE_IN_DECK; amount: number }
  | { kind: typeof BATTLE_EVENT.DISCARD; cardId: string; instanceId: number }
  | { kind: typeof BATTLE_EVENT.REVEAL; cardId: string; instanceId: number }
  | { kind: typeof BATTLE_EVENT.POWER; heroId: string }
  | { kind: typeof BATTLE_EVENT.UNIT_DAMAGE; instanceId: number; cardId: string; amount: number; poison?: boolean }
  | { kind: typeof BATTLE_EVENT.ATTACK; attackerId: number; attackPower: number; target: AttackTarget; cardId: string; defenderId?: string }
  | { kind: typeof BATTLE_EVENT.HERO_DAMAGE; amount: number; lethal: boolean; poison?: boolean }
  | { kind: typeof BATTLE_EVENT.FATIGUE | typeof BATTLE_EVENT.HERO_HEAL; amount: number }
  | { kind: typeof BATTLE_EVENT.RESULT; winner: PlayerIndex | null }

export interface BattleLogSubject {
  concealedCost?: number
  type: (typeof LOG_SUBJECT)[keyof typeof LOG_SUBJECT]
  id: string
  owner: PlayerIndex
}

export interface BattleLogDetails {
  concealedCost?: number
  source?: BattleLogSubject
  targets?: BattleLogSubject[]
  targetIds?: (number | string)[]
}

export type BattleLogEntry = BattleLogEvent & BattleLogDetails & { turn: number; owner: PlayerIndex }

export interface BattleResult {
  winner: PlayerIndex | null
  reason: (typeof BATTLE_END_REASON)[keyof typeof BATTLE_END_REASON]
}

export interface OwnedCard<Owner = PlayerIndex> {
  owner: Owner
  cardId: string
}

export interface OpeningCards<Owner = PlayerIndex> {
  hand?: OwnedCard<Owner>[]
  board?: OwnedCard<Owner>[]
  projects?: OwnedCard<Owner>[]
}

export interface BattleState {
  readonly customCards?: readonly CardDefinition[]
  afterMulligan?: OpeningCards
  allowedVictorySources?: OwnedCard[]
  costModifiers?: { owner: PlayerIndex; modifier: CostModifier }[]
  valueModifiers?: { owner: PlayerIndex; modifier: ValueModifier; source?: EffectSource }[]
  hooks?: BattleHooks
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
    options: ChoicePlan
    committedPlay?: { choices: EffectSelections; historyIndex: number }
  } | null
  events: ResolutionStep[]
  actionSteps: ResolutionStep[]
  result: BattleResult | null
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
