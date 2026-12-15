import { STATUS } from '../../../constants/battle/mechanics.ts'
import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_RULES, COMBAT_TAGS, PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { battleActionGroups } from '../../battle/actions.ts'
import { hasActiveTaunt } from '../../battle/board/concealment.ts'
import { inFormation, unitAtSlot } from '../../battle/board/positions.ts'
import { battleCards } from '../../battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../battle/cards/cardCost.ts'
import { canAttackMinion } from '../../battle/combat/combat.ts'
import { opponent } from '../../battle/players.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../../battle/types.ts'
import { planningPosition } from '../planning.ts'
import { cardFeatures } from './cardFeatures.ts'

const SIDES = ['own', 'enemy'] as const
const SLOTS = Array.from({ length: BATTLE_RULES.BOARD_SLOTS }, (_, i) => i)
const COST_BINS = Array.from({ length: BATTLE_RULES.MANA_LIMIT + 1 }, (_, i) => i)
export const HAND_FIELDS = [
  ...Object.keys(emptyHand()), ...COST_BINS.map(cost => 'cost.' + cost),
]

const UNIT_FIELDS: Record<string, (unit: BattleUnit, view: BattleState, owner: PlayerIndex) => number | boolean> = {
  occupied: () => true,
  wholeBoard: unit => Boolean(unit.occupiesWholeBoard),
  attack: unit => unit.attack,
  health: unit => unit.health,
  maxHealth: unit => unit.maxHealth,
  ready: (unit, view, owner) => view.active === owner && !unit.attacked && canAttackMinion(view, unit),
  concealed: unit => unit.concealedCost !== undefined,
  taunt: hasActiveTaunt,
  shield: unit => unit.tags.includes(COMBAT_TAGS.SHIELD),
  stealth: unit => unit.tags.includes(COMBAT_TAGS.STEALTH),
  immune: unit => unit.tags.includes(COMBAT_TAGS.IMMUNE),
  lifesteal: unit => unit.tags.includes(COMBAT_TAGS.LIFESTEAL),
  cleave: unit => unit.tags.includes(COMBAT_TAGS.CLEAVE),
  overwhelm: unit => unit.tags.includes(COMBAT_TAGS.OVERWHELM),
  rush: unit => unit.tags.includes(COMBAT_TAGS.RUSH),
  charge: unit => unit.tags.includes(COMBAT_TAGS.CHARGE),
  poison: unit => unit.statuses?.[STATUS.POISON]?.stacks ?? 0,
  cooling: unit => Boolean(unit.statuses?.[STATUS.COOLING]),
  equipment: unit => unit.equipment?.length ?? 0,
  friendlyLinks: (unit, view, owner) => linksTo(unit, view, owner),
  enemyLinks: (unit, view, owner) => linksTo(unit, view, opponent(owner)),
  formation: (unit, view, owner) => inFormation(view, owner, unit),
  ongoing: (unit, view) => cardFeatures(battleCards(view).get(unit.cardId)!).ongoing,
}

function linksTo(unit: BattleUnit, view: BattleState, side: PlayerIndex) {
  return unit.links?.filter(id => view.players[side].board.some(other => other?.instanceId === id)).length ?? 0
}

function emptyHand() {
  return {
    units: 0, spells: 0, projects: 0, equipment: 0, tokens: 0, temporary: 0,
    discard: 0, discardReward: 0, discardWhileHeld: 0, graveyard: 0, exile: 0,
  }
}

export function handValues(view: BattleState, side: PlayerIndex, visible: boolean) {
  const values = emptyHand()
  const costs = COST_BINS.map(() => 0)
  if (!visible) return [...Object.values(values), ...costs]

  const cards = battleCards(view)
  for (const entry of view.players[side].hand) {
    const card = cards.get(entry.cardId)!
    const flags = cardFeatures(card)
    const cost = effectiveCardCost(entry, card, view, side)

    costs[Math.min(cost, BATTLE_RULES.MANA_LIMIT)]++
    values.units += Number(card.type === CARD_TYPES.UNIT)
    values.spells += Number(card.type === CARD_TYPES.SPELL)
    values.projects += Number(card.type === CARD_TYPES.PROJECT)
    values.equipment += Number(card.type === CARD_TYPES.EQUIPMENT)
    values.tokens += Number(flags.token)
    values.temporary += Number(Boolean(entry.discardAtTurnEnd))
    values.discard += Number(flags.discard)
    values.discardReward += Number(flags.discardReward)
    values.discardWhileHeld += Number(flags.discardWhileHeld)
    values.graveyard += Number(flags.graveyard)
    values.exile += Number(flags.exile)
  }

  return [...Object.values(values), ...costs]
}

const SIDE_FIELDS: Record<string, (view: BattleState, side: PlayerIndex) => number | boolean> = {
  active: (view, side) => view.active === side,
  health: (view, side) => view.players[side].health,
  maxHealth: (view, side) => view.players[side].maxHealth,
  mana: (view, side) => view.players[side].mana,
  maxMana: (view, side) => view.players[side].maxMana,
  powerUsed: (view, side) => view.players[side].powerUsed,
  fatigue: (view, side) => view.players[side].fatigue,
  poison: (view, side) => view.players[side].statuses[STATUS.POISON]?.stacks ?? 0,
  deckSize: (view, side) => view.players[side].deck.length,
  handSize: (view, side) => view.players[side].hand.length,
  graveyardSize: (view, side) => view.players[side].graveyard.length,
  exileSize: (view, side) => view.players[side].exile.length,
  project: (view, side) => Boolean(view.players[side].project),
  projectCompleted: (view, side) => Boolean(view.players[side].project?.completed),
  projectProgress: (view, side) => {
    const project = view.players[side].project

    return project ? project.progress / battleCards(view).get(project.cardId)!.project!.goal : 0
  },
}

const unitReaders = Object.values(UNIT_FIELDS)
const sideReaders = Object.values(SIDE_FIELDS)
export const FEATURE_NAMES = [
  'turn', 'own.playableCards', 'own.powerAvailable',
  ...SIDES.flatMap(prefix => [
    ...Object.keys(SIDE_FIELDS).map(key => prefix + '.' + key),
    prefix + '.hand.visible',
    ...HAND_FIELDS.map(key => prefix + '.hand.' + key),
    ...SLOTS.flatMap(slot => Object.keys(UNIT_FIELDS).map(key => prefix + '.slot.' + slot + '.' + key)),
  ]),
] as const

// Encode only the information used by this side's planner. Never pass a raw opponent hand to the readers.
export function positionFeatures(state: BattleState, owner: PlayerIndex): Float32Array {
  return positionFeaturesFromView(planningPosition(state, owner).view, owner)
}

// Only for descendants of a masked search root. Never pass an unfiltered opponent hand here.
export function positionFeaturesFromView(view: BattleState, owner: PlayerIndex): Float32Array {
  const features = new Float32Array(FEATURE_NAMES.length)
  let offset = 0
  let playable = 0
  let power = false

  if (view.active === owner) {
    for (const group of battleActionGroups(view, owner)) {
      const first = group.actions[0]
      if (!first || !group.choices) continue
      if (first.type === BATTLE_ACTION.POWER) power = true
      if (BATTLE_FIELD.INSTANCE_ID in first) playable++
    }
  }
  features[offset++] = view.turn
  features[offset++] = playable
  features[offset++] = Number(power)

  for (const side of [owner, opponent(owner)]) {
    const visible = side === owner || view.players[owner].opponentHandRevealed

    for (const read of sideReaders) features[offset++] = Number(read(view, side))
    features[offset++] = Number(visible)
    for (const value of handValues(view, side, visible)) features[offset++] = value
    for (const slot of SLOTS) {
      const index = owner === PLAYER_INDEX.PLAYER ? slot : SLOTS.length - 1 - slot
      const unit = unitAtSlot(view.players[side].board, index)

      if (!unit) offset += unitReaders.length
      else for (const read of unitReaders) features[offset++] = Number(read(unit, view, side))
    }
  }
  if (offset !== features.length || !features.every(Number.isFinite)) throw new Error('Invalid AI feature vector')

  return features
}
