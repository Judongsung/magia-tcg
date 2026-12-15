import { STATUS } from '../../../constants/battle/mechanics.ts'
import { COMBAT_TAGS, MANA_TOKEN_ID } from '../../../constants/battle/rules.ts'
import { hasActiveTaunt } from '../../battle/board/concealment.ts'
import { inFormation } from '../../battle/board/positions.ts'
import { battleCards } from '../../battle/cards/cardCatalog.ts'
import { canAttackMinion } from '../../battle/combat/combat.ts'
import { heroCanPreventDamage } from '../../battle/hooks.ts'
import { opponent } from '../../battle/players.ts'
import type { BattleState, PlayerIndex } from '../../battle/types.ts'
import type { Strategy } from '../strategy.ts'
import { cardFeatures } from './cardFeatures.ts'
import { HAND_FIELDS, handValues } from './features.ts'

const PROFILE_FIELDS = ['aggression', 'control', 'engine', 'resource', 'swarm', 'preservation', 'tempo', 'synergy'] as const

function totals() {
  return {
    health: 0, maxMana: 0, fatigue: 0, poison: 0, prevention: 0,
    handSize: 0, deckSize: 0, graveyard: 0, exile: 0, progress: 0, modifiers: 0,
    units: 0, attack: 0, unitHealth: 0, readyAttack: 0, highestAttack: 0,
    taunts: 0, tauntHealth: 0, shields: 0, stealth: 0, lifesteal: 0, concealed: 0,
    ongoing: 0, formation: 0, equipment: 0, poisoned: 0,
  }
}

function aggregate(view: BattleState, owner: PlayerIndex) {
  const player = view.players[owner]
  const cards = battleCards(view)
  const result = totals()

  result.health = player.health
  result.maxMana = player.maxMana
  result.fatigue = player.fatigue
  result.poison = player.statuses[STATUS.POISON]?.stacks ?? 0
  result.prevention = Number(heroCanPreventDamage(view, owner))
  result.handSize = player.hand.length
  result.deckSize = player.deck.length
  result.graveyard = player.graveyard.length
  result.exile = player.exile.length
  if (player.project) result.progress = player.project.progress / cards.get(player.project.cardId)!.project!.goal
  for (const entry of view.valueModifiers ?? []) {
    if (entry.owner === owner) result.modifiers += entry.modifier.amount
  }

  for (const unit of player.board) {
    if (!unit) continue
    result.units++
    result.attack += unit.attack
    result.unitHealth += unit.health
    result.highestAttack = Math.max(result.highestAttack, unit.attack)
    if (owner === view.active && !unit.attacked && canAttackMinion(view, unit)) result.readyAttack += unit.attack
    if (hasActiveTaunt(unit)) {
      result.taunts++
      result.tauntHealth += unit.health
    }
    result.shields += Number(unit.tags.includes(COMBAT_TAGS.SHIELD))
    result.stealth += Number(unit.tags.includes(COMBAT_TAGS.STEALTH))
    result.lifesteal += Number(unit.tags.includes(COMBAT_TAGS.LIFESTEAL))
    result.concealed += Number(unit.concealedCost !== undefined)
    result.ongoing += Number(cardFeatures(cards.get(unit.cardId)!).ongoing)
    result.formation += Number(inFormation(view, owner, unit))
    result.equipment += unit.equipment?.length ?? 0
    result.poisoned += unit.statuses?.[STATUS.POISON]?.stacks ?? 0
  }

  return result
}

const KEYS = Object.keys(totals()) as (keyof ReturnType<typeof totals>)[]
export const TURN_FEATURE_NAMES = [
  'turn', 'own.manaTokens', 'own.discounts', 'own.pressure', 'enemy.pressure',
  ...PROFILE_FIELDS.map(field => 'profile.' + field),
  ...HAND_FIELDS.map(field => 'own.hand.' + field),
  ...['own', 'enemy', 'difference'].flatMap(side => KEYS.map(key => side + '.' + key)),
]

// Observe the completed turn from the side that passed. The incoming player's hand is private.
export function turnFeaturesFromView(view: BattleState, owner: PlayerIndex, profile: Strategy) {
  const own = aggregate(view, owner)
  const enemy = aggregate(view, opponent(owner))
  let tokens = 0
  let discounts = 0

  for (const card of view.players[owner].hand) {
    tokens += Number(card.cardId === MANA_TOKEN_ID)
    discounts += (card.handCostReduction ?? 0) + (card.nextUseCostReduction ?? 0) - (card.costAdjustment ?? 0)
  }

  const features = Float32Array.from([
    view.turn, tokens, discounts, own.attack - enemy.health, enemy.readyAttack - own.health,
    ...PROFILE_FIELDS.map(field => profile[field] ?? 0),
    ...handValues(view, owner, true), ...Object.values(own), ...Object.values(enemy),
    ...KEYS.map(key => own[key] - enemy[key]),
  ])
  if (features.length !== TURN_FEATURE_NAMES.length || !features.every(Number.isFinite)) throw new Error('Invalid turn features')

  return features
}
