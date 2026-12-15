import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_RULES, COMBAT_TAGS } from '../../../src/constants/battle/rules.ts'
import { CARD_TYPES } from '../../../src/constants/cards/definition.ts'
import { actionGroupSize, battleActionGroups } from '../../../src/game/battle/actions.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../../src/game/battle/cards/cardCost.ts'
import { baseUnitStats } from '../../../src/game/cards/definition.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import { selfAura } from './selfAura.ts'
import type { BattleAction, BattlePlayer, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'

export const MANA_COLUMNS = [
  'netMana', 'newUnits', 'newAttack', 'newHealth', 'newImmediate', 'newTaunt',
  'newSpells', 'newEquipment', 'newProjects', 'newPower', 'newCostPair',
]
export const NO_MANA_OPTIONS = MANA_COLUMNS.map(() => 0)

// Query the engine's placement and target rules with a larger spending budget.
// Keep the current board, do not apply the action or assume any future draws.
export function manaOptions(view: BattleState, owner: PlayerIndex, action: BattleAction, cost: number,
  gain: number) {
  if (action.type !== BATTLE_ACTION.CAST && action.type !== BATTLE_ACTION.POWER &&
      action.type !== BATTLE_ACTION.MANA_TOKEN) return NO_MANA_OPTIONS

  const player = view.players[owner]
  const mana = Math.min(BATTLE_RULES.MANA_LIMIT, player.mana - cost + gain)
  if (mana <= player.mana || view.pendingChoice || view.pendingSummon || view.active !== owner) return NO_MANA_OPTIONS

  const source = action.type === BATTLE_ACTION.POWER ? undefined : action.instanceId
  const hand = player.hand.filter(c => c.instanceId !== source)
  const powerUsed = player.powerUsed || action.type === BATTLE_ACTION.POWER
  const players: [BattlePlayer, BattlePlayer] = [...view.players]

  players[owner] = { ...player, mana, hand, powerUsed }

  const budget = { ...view, players }
  const cards = battleCards(view)
  const prices: number[] = []
  let units = 0, attack = 0, health = 0, immediate = 0, taunt = 0
  let spells = 0, equipment = 0, projects = 0, power = 0

  for (const group of battleActionGroups(budget, owner, a => BATTLE_FIELD.INSTANCE_ID in a || a.type === BATTLE_ACTION.POWER)) {
    if (!actionGroupSize(group)) continue
    const next = group.actions[0]
    if (next.type === BATTLE_ACTION.POWER) {
      const price = findHero(player.heroId)!.power.cost
      prices.push(price)
      power = Number(price > player.mana)
      continue
    }
    if (!(BATTLE_FIELD.INSTANCE_ID in next)) continue
    const entry = hand.find(c => c.instanceId === next.instanceId)!
    const card = cards.get(entry.cardId)!
    const price = effectiveCardCost(entry, card, budget, owner)

    prices.push(price)
    if (price <= player.mana) continue
    if (card.type === CARD_TYPES.UNIT) {
      const stats = baseUnitStats(card, undefined, cardStatBonus(entry))
      const aura = selfAura(budget, owner, card)
      const tags = [...card.tags, ...aura.tags]

      units++
      attack = Math.max(attack, stats.attack + aura.attack)
      health = Math.max(health, stats.health + aura.health)
      immediate += Number(tags.includes(COMBAT_TAGS.RUSH) || tags.includes(COMBAT_TAGS.CHARGE))
      taunt += Number(tags.includes(COMBAT_TAGS.TAUNT))
    }
    if (card.type === CARD_TYPES.SPELL) spells++
    if (card.type === CARD_TYPES.EQUIPMENT) equipment++
    if (card.type === CARD_TYPES.PROJECT) projects++
  }

  // This is only a cost pairing. Targets and room may change between two plays.
  const pair = prices.some((a, i) => a <= player.mana && prices.some((b, j) =>
    i < j && b <= player.mana && a + b > player.mana && a + b <= mana))

  return [mana - player.mana, units, attack, health, immediate, taunt, spells, equipment, projects, power, Number(pair)]
}
