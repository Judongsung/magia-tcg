export const EFFECT = {
  DAMAGE: 'damage',
  HEAL: 'heal',
  REPAIR: 'repair',
  BUFF: 'buff',
  DRAW: 'draw',
  DRAW_TO_HAND_LIMIT: 'drawToHandLimit',
  GAIN_MANA: 'gainMana',
  CHOOSE_ONE: 'chooseOne',
  CREATE_CARD: 'createCard',
  SEARCH_CARD: 'searchCard',
  REVEAL_ENEMY_HAND: 'revealEnemyHand',
  SUMMON: 'summon',
} as const

export const CARD_ZONE = {
  HAND: 'hand',
  DECK: 'deck',
  GRAVEYARD: 'graveyard',
} as const

export const TRIGGER = {
  PLAY: 'onPlay',
  ENTER: 'onEnter',
  DEATH: 'onDeath',
} as const

export const ROOT_EFFECT_PATH = 'effects'

export const EFFECT_SIDE = {
  FRIENDLY: 'friendly',
  ENEMY: 'enemy',
} as const

export const EFFECT_TARGET = {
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
  CHOSEN_ENEMY: 'chosenEnemy',
} as const
