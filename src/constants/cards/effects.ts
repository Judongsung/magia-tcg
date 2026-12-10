export const DESTROY_ON_EXILE = 'destroy'
export const CHOICE_SUFFIX = {
  SECONDARY: '/secondary',
  DISCARD: '/discard',
  ENEMY: '/enemy',
  MEMBER: '/member/',
} as const

export const TARGET_PREFIX = {
  CHOSEN: 'chosen',
  RANDOM: 'random',
  ALL: 'all',
} as const

export const UNIT_STAT = { ATTACK: 'attack', HEALTH: 'health' } as const
export type UnitStat = typeof UNIT_STAT[keyof typeof UNIT_STAT]
export const DEFAULT_UNIT_STAT_COMPARISON = { source: UNIT_STAT.ATTACK, target: UNIT_STAT.HEALTH } as const
export const SUMMON_STAT_BONUS_FROM_SACRIFICE = 'sacrificedStats'

export const AURA_TYPE = { DAMAGE_REDUCTION: 'damageReduction', STAT: 'stat', GRANT_TAG: 'grantTag', SET_ATTACK_FROM_SOURCE: 'setAttackFromSource', STAT_FROM_SOLE_ENEMY_ATTACK: 'statFromSoleEnemyAttack' } as const
export const AURA_ATTACK_SOURCE = 'source'

export const REPEAT_MODE = { COUNT: 'count', CONDITIONS: 'conditions', DRAWN_CARD: 'drawnCard' } as const

export const EFFECT = {
  REPEAT: 'repeat',
  REACT_THIS_TURN: 'reactThisTurn',
  REACT_TO_CARDS_THIS_TURN: 'reactToCardsThisTurn',
  SCHEDULE_TURN_START: 'scheduleTurnStart',
  CHANGE_MANA: 'changeMana',
  SHUFFLE_BOARD: 'shuffleBoard',
  REQUEST_VICTORY: 'requestVictory',
  ADD_ATTACK_POWER: 'addAttackPower',
  DAMAGE: 'damage',
  ADD_VALUE_MODIFIER: 'addValueModifier',
  SET_CARD_COST: 'setCardCost',
  RANDOM_ATTACK_RAMPAGE: 'randomAttackRampage',
  HEAL: 'heal',
  REPAIR: 'repair',
  BUFF: 'buff',
  DRAW: 'draw',
  CAST_SOURCE_FROM_HAND: 'castSourceFromHand',
  DRAW_TO_HAND_LIMIT: 'drawToHandLimit',
  GAIN_EMPTY_MANA_CRYSTAL: 'gainEmptyManaCrystal',
  CHOOSE_ONE: 'chooseOne',
  CREATE_CARD: 'createCard',
  CREATE_ADJUSTED_CARD: 'createAdjustedCard',
  CREATE_RANDOM_CARD: 'createRandomCard',
  SEARCH_CARD: 'searchCard',
  REVEAL_ENEMY_HAND: 'revealEnemyHand',
  SUMMON: 'summon',
  GRANT_TAG: 'grantTag',
  CONNECT: 'connect',
  APPLY_STATUS: 'applyStatus',
  REMOVE_STATUS: 'removeStatus',
  REMOVE_NEGATIVE_STATUSES: 'removeNegativeStatuses',
  EXTEND_STATUS: 'extendStatus',
  DAMAGE_FROM_STATUS: 'damageFromStatus',
  MOVE_CARD: 'moveCard',
  EXILE: 'exile',
  DESTROY_EQUIPMENT: 'destroyEquipment',
  DESTROY_WEAKER_ENEMY: 'destroyWeakerEnemy',
  SACRIFICE_UNIT: 'sacrificeUnit',
  CONSUME_SOURCE_CARD: 'consumeSourceCard',
  CONSUME_HAND_CARD: 'consumeHandCard',
  CONSUME_HAND_FUEL_FOR_DAMAGE: 'consumeHandFuelForDamage',
  BRANCH_BY_TARGET_KIND: 'branchByTargetKind',
  REDUCE_RANDOM_HAND_COST: 'reduceRandomHandCost',
  CREATE_CARD_IF_TARGET_SURVIVES: 'createCardIfTargetSurvives',
  DISCOVER_CARD: 'discoverCard',
  RANDOM_EFFECT: 'randomEffect',
  TRANSFORM_ZONE_CARDS: 'transformZoneCards',
  TRANSFORM_SELF_INTO_TARGET: 'transformSelfIntoTarget',
  ABSORB_FRIENDLY_UNITS: 'absorbFriendlyUnits',
  READY_ATTACKED_UNITS: 'readyAttackedUnits',
  SUMMON_TO_DESIGNATED_SLOTS: 'summonToDesignatedSlots',
  DISCARD_FROM_HAND: 'discardFromHand',
  REVIVE_TO_DESIGNATED_SLOTS: 'reviveToDesignatedSlots',
  EFFECT_AT_SLOT: 'effectAtSlot',
} as const

export const CARD_ZONE = {
  HAND: 'hand',
  DECK: 'deck',
  GRAVEYARD: 'graveyard',
  EXILE: 'exile',
  BOARD: 'board',
} as const

export const CREATED_CARD_SOURCE = { SPECIFIED: 'specified', SELF: 'self' } as const

export const TRIGGER = {
  PLAY: 'onPlay',
  ENTER: 'onEnter',
  DEATH: 'onDeath',
  DRAW: 'onDraw',
  EXILE: 'onExile',
  EQUIP: 'onEquip',
  UNEQUIP: 'onUnequip',
  PROJECT: 'onProjectComplete',
  TURN_START: 'turnStart',
  TURN_END: 'turnEnd',
  KILLED_BY_ATTACK: 'onKilledByAttack',
  COMBAT_DEATH: 'onCombatDeath',
  ATTACKING: 'onAttacking',
  ATTACK_TARGETED: 'onAttackTargeted',
  ATTACK_RESOLVED: 'onAttackResolved',
  COMBAT_RESOLVED: 'onCombatResolved',
  COMBAT_SURVIVED: 'onCombatSurvived',
  ATTACK_SURVIVED: 'onAttackSurvived',
  TAKE_DAMAGE: 'onTakeDamage',
  FRIENDLY_CARD_PLAYED: 'onFriendlyCardPlayed',
  FRIENDLY_UNIT_ATTACK: 'onFriendlyUnitAttack',
  FRIENDLY_UNIT_DEATH: 'onFriendlyUnitDeath',
  FRIENDLY_SPELL_PLAYED: 'onFriendlySpellPlayed',
} as const

export const TURN_REACTION_TRIGGERS = [TRIGGER.FRIENDLY_CARD_PLAYED, TRIGGER.FRIENDLY_UNIT_DEATH] as const

export const ROOT_EFFECT_PATH = 'effects'
export const EQUIPMENT_HOST_KEY = 'host'
export const STOP_SELECTION = 'stop'

export const DEFAULT_CONDITION_MINIMUM = 1
export const CONDITION = {
  UNIT_COUNT: 'unitCount',
  HAND_CARD: 'handCard',
  HERO_STATUS: 'heroStatus',
  GAME_STAT: 'gameStat',
  PROJECT_STARTED: 'projectStarted',
  PLAYER_FACTION: 'playerFaction',
} as const

export const EFFECT_SIDE = {
  FRIENDLY: 'friendly',
  ENEMY: 'enemy',
} as const

export const BOARD_POSITION_TARGET = {
  ADJACENT_ALLIES: 'adjacentAllies',
  LEFT_FRIENDLY_UNIT: 'leftFriendlyUnit',
  RIGHT_FRIENDLY_UNIT: 'rightFriendlyUnit',
  FACING_ENEMY_UNIT: 'facingEnemyUnit',
} as const

export function isBoardPositionTarget(target?: string) {
  return Object.values(BOARD_POSITION_TARGET).some(position => position === target)
}

export const EFFECT_TARGET = {
  ...BOARD_POSITION_TARGET,
  SELF_CARD: 'selfCard',
  EQUIPPED_HOST: 'equippedHost',
  ENEMIES_FACING_ALLIES: 'allEnemiesFacingAllies',
  CHOSEN_ANY_ENEMY_UNIT: 'chosenAnyEnemyUnit',
  ENEMY_FACING_ATTACKER: 'enemyFacingAttacker',
  EVENT_SOURCE_UNIT: 'eventSourceUnit',
  BRANCH_TARGET: 'branchTarget',
  RANDOM_ENEMY_UNIT: 'randomEnemyUnit',
  RANDOM_ENEMY: 'randomEnemy',
  RANDOM_FRIENDLY_UNIT: 'randomFriendlyUnit',
  RANDOM_UNIT: 'randomUnit',
  RANDOM_HERO: 'randomHero',
  RANDOM_HAND_CARD: 'randomFriendlyHandCard',
  RANDOM_HAND_UNIT: 'randomFriendlyHandUnit',
  CHOSEN_HAND_CARD: 'chosenFriendlyHandCard',
  HAND_UNITS: 'allFriendlyHandUnits',
  DECK_UNITS: 'allFriendlyDeckUnits',
  ALLIES_IN_FORMATION: 'alliesInFormation',
  OTHER_FRIENDLY_UNIT: 'chosenOtherFriendlyUnit',
  ENEMY_OR_DAMAGED_HERO: 'chosenEnemyUnitOrDamagedFriendlyHero',
  RECOVERABLE_FRIENDLY: 'chosenRecoverableFriendlyUnit',
  POISONED_FRIENDLY: 'chosenPoisonedFriendlyUnit',
  POISONED_ENEMY: 'chosenPoisonedEnemyUnit',
  CONNECTED_ENEMY: 'chosenConnectedEnemyUnit',
  OTHER_UNIT: 'chosenOtherUnit',
  CONNECTED_ALLIES: 'allConnectedFriendlyUnits',
  ENEMY_EQUIPMENT: 'chosenEnemyEquipment',
  FRIENDLY_EQUIPMENT: 'chosenFriendlyEquipment',
  GRAVEYARD_UNIT: 'chosenFriendlyGraveyardUnit',
  RANDOM_GRAVEYARD_CARD: 'randomFriendlyGraveyardCard',
  EXILED_CARD: 'chosenFriendlyExileCard',
  FRIENDLY_EMPTY_SLOT: 'chosenFriendlyEmptySlot',
  FRIENDLY_HERO: 'friendlyHero',
  ENEMY_HERO: 'enemyHero',
  SELF: 'self',
  FRIENDLY_UNITS: 'allFriendlyUnits',
  DAMAGED_FRIENDLY_UNITS: 'allDamagedFriendlyUnits',
  OTHER_FRIENDLY_UNITS: 'allOtherFriendlyUnits',
  ENEMY_UNITS: 'allEnemyUnits',
  CHOSEN_FRIENDLY_UNIT: 'chosenFriendlyUnit',
  CHOSEN_DAMAGED_FRIENDLY_UNIT: 'chosenDamagedFriendlyUnit',
  CHOSEN_ENEMY_UNIT: 'chosenEnemyUnit',
  WEAKER_ENEMY_UNITS: 'allWeakerEnemyUnits',
  CHOSEN_WEAKER_ENEMY_UNIT: 'chosenWeakerEnemyUnit',
  CHOSEN_ENEMY: 'chosenEnemy',
} as const

const CARD_BUFF_ZONES: Partial<Record<string, typeof CARD_ZONE.HAND | typeof CARD_ZONE.DECK>> = {
  [EFFECT_TARGET.SELF_CARD]: CARD_ZONE.HAND,
  [EFFECT_TARGET.HAND_UNITS]: CARD_ZONE.HAND,
  [EFFECT_TARGET.RANDOM_HAND_UNIT]: CARD_ZONE.HAND,
  [EFFECT_TARGET.DECK_UNITS]: CARD_ZONE.DECK,
}

export function cardBuffZone(target?: string) {
  return target && Object.hasOwn(CARD_BUFF_ZONES, target) ? CARD_BUFF_ZONES[target] : undefined
}
export const COST_OPERATION = { ADD: 'add', SET: 'set' } as const

export function isChosenTarget(selector?: string) {
  return Boolean(selector?.startsWith(TARGET_PREFIX.CHOSEN) && selector !== EFFECT_TARGET.FRIENDLY_EMPTY_SLOT)
}
