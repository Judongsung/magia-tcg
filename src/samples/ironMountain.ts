import { IRON_MOUNTAIN_SAMPLE_RULES } from '../constants/battle/samples.ts'
import { COMBAT_TAGS } from '../constants/battle/rules.ts'
import { STAT } from '../constants/battle/stats.ts'
import { CARD_TAG, CARD_TYPES } from '../constants/cards/definition.ts'
import { COST_OPERATION, EFFECT, EFFECT_TARGET, TRIGGER } from '../constants/cards/effects.ts'
import { FACTION } from '../constants/factions.ts'
import { registerBattleCards } from '../data/cards/index.ts'
import { registerTestHero } from '../data/heroes/index.ts'
import type { CardDefinition } from '../game/cards/definition.ts'
import type { BattleDecks } from '../game/decks/definition.ts'
import type { HeroDefinition } from '../game/heroes/definition.ts'
import { placeUnit, unitPlacementSlots } from '../game/battle/board/board.ts'
import { finishBattleSample, openSampleBattle, TOME_SAMPLE_DECKS } from './battle.ts'

const IRON_MOUNTAIN_ART = 'assets/heroes/iron-mountain.png'

export const IRON_MOUNTAIN_SAMPLE_CARD: CardDefinition = {
  id: 'sample-iron-mountain',
  faction: FACTION.PRINCIPIA,
  type: CARD_TYPES.UNIT,
  cost: 6,
  attack: 4,
  health: IRON_MOUNTAIN_SAMPLE_RULES.BOSS_HEALTH,
  tags: [CARD_TAG.IRON_MOUNTAIN, COMBAT_TAGS.INSCRUTABLE, COMBAT_TAGS.OVERWHELM, COMBAT_TAGS.CLEAVE],
  effects: [],
  artUrl: IRON_MOUNTAIN_ART,
  artCrop: { x: 0.62, y: 0.27, zoom: 1.31, origin: { x: 0.62, y: 1 } },
}

export const TIME_FREEZE_SAMPLE_CARD: CardDefinition = {
  id: 'sample-time-freeze',
  faction: FACTION.NEUTRAL,
  type: CARD_TYPES.SPELL,
  cost: IRON_MOUNTAIN_SAMPLE_RULES.TIME_FREEZE_COST,
  tags: [],
  collectible: false,
  effects: [{ trigger: TRIGGER.PLAY, type: EFFECT.EXILE, target: EFFECT_TARGET.ENEMY_UNITS,
    filter: { cardId: IRON_MOUNTAIN_SAMPLE_CARD.id } }],
}

export const IRON_MOUNTAIN_SAMPLE_HERO: HeroDefinition = {
  id: 'sample-iron-mountain-hero',
  faction: FACTION.PRINCIPIA,
  opponentOnly: true,
  maxHealth: IRON_MOUNTAIN_SAMPLE_RULES.ENEMY_HERO_HEALTH,
  power: { cost: 0, effects: [] },
  portraitUrl: IRON_MOUNTAIN_ART,
  portraitCrop: { x: 0.62, y: 0.16, zoom: 1.55 },
}

export const IRON_MOUNTAIN_SAMPLE_DECKS: BattleDecks = [
  TOME_SAMPLE_DECKS[0],
  { ...TOME_SAMPLE_DECKS[1], heroId: IRON_MOUNTAIN_SAMPLE_HERO.id },
]

const SAMPLE_ATTACKERS = [
  { cardId: 'emp-bishin-master', slot: 1 },
  { cardId: 'emp-recruit', slot: 2 },
] as const
const SAMPLE_SPELL_ID = 'emp-volley'

export function registerIronMountainSample() {
  const unregisterCards = registerBattleCards([IRON_MOUNTAIN_SAMPLE_CARD, TIME_FREEZE_SAMPLE_CARD])
  const unregisterHero = registerTestHero(IRON_MOUNTAIN_SAMPLE_HERO)

  return () => {
    unregisterHero()
    unregisterCards()
  }
}

export function createIronMountainSample() {
  const state = openSampleBattle(IRON_MOUNTAIN_SAMPLE_DECKS)
  const [player, enemy] = state.players
  const card = IRON_MOUNTAIN_SAMPLE_CARD
  const [bossSlot] = unitPlacementSlots(enemy, card)
  const objectiveCard = TIME_FREEZE_SAMPLE_CARD.id

  placeUnit(state, 1, bossSlot, { cardId: card.id, instanceId: state.nextInstanceId++ })
  for (const { cardId, slot } of SAMPLE_ATTACKERS) {
    placeUnit(state, 0, slot, { cardId, instanceId: state.nextInstanceId++ })
    player.board[slot]!.summonedTurn = state.turn - 1
  }
  player.mana = player.maxMana = card.cost
  player.hand.push({ cardId: SAMPLE_SPELL_ID, instanceId: state.nextInstanceId++ }, { cardId: objectiveCard, instanceId: state.nextInstanceId++ })
  state.spellObjective = { owner: 0, cardId: objectiveCard }
  state.costModifiers = [{
    owner: 0,
    modifier: {
      operation: COST_OPERATION.ADD,
      filter: { cardId: objectiveCard },
      amount: { stat: STAT.ENEMY_DAMAGE_DEALT, multiplier: IRON_MOUNTAIN_SAMPLE_RULES.TIME_FREEZE_COST_PER_DAMAGE },
    },
  }]

  return finishBattleSample(state)
}
