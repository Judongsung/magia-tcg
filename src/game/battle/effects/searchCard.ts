import { BATTLE_RULES } from '../../../constants/battle.ts'
import { CARD_ZONE } from '../../../constants/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { applyCardDiscount } from '../cardCost.ts'
import { randomIndex } from '../random.ts'
import { drawCards } from '../setup.ts'
import type { BattleCard, BattlePlayer } from '../types.ts'
import { hasOnlyFields, optionalCount } from './fields.ts'
import type { EffectHandler } from './types.ts'

function matches(entry: BattleCard, effect: CardEffect) {
  const card = cardsById.get(entry.cardId)!
  const filter = effect.filter

  if (effect.cardIds && !effect.cardIds.includes(card.id)) return false
  if (effect.cardId && card.id !== effect.cardId) return false
  if (filter?.tag && !card.tags.includes(filter.tag)) return false
  if (filter?.type && card.type !== filter.type) return false

  return filter?.collectible === undefined || (card.collectible !== false) === filter.collectible
}

function* searchZones(player: BattlePlayer, effect: CardEffect) {
  for (const zone of effect.fromZones!) {
    if (zone !== CARD_ZONE.DECK && zone !== CARD_ZONE.GRAVEYARD) {
      throw new Error(`Unsupported search zone: ${zone}`)
    }

    const pile = player[zone]
    const candidates = pile.filter(entry => matches(entry, effect))

    if (candidates.length) yield { pile, candidates }
  }
}

export const searchCard: EffectHandler = {
  supports(effect) {
    const filter = effect.filter

    if (filter && !Object.keys(filter).every(key => ['tag', 'type', 'collectible'].includes(key))) return false
    if (effect.cardId && effect.cardIds) return false

    return effect.to === CARD_ZONE.HAND && !!effect.fromZones?.length
      && effect.fromZones.every(zone => zone === CARD_ZONE.DECK || zone === CARD_ZONE.GRAVEYARD)
      && optionalCount(effect.fallbackDraw) && optionalCount(effect.costReduction) && optionalCount(effect.minimumCost)
      && hasOnlyFields(effect, 'cardId', 'cardIds', 'filter', 'fromZones', 'to',
        'fallbackDraw', 'optionalTarget', 'costReduction', 'minimumCost')
  },
  canPlay(state, owner, effect) {
    if (effect.fallbackDraw) return true

    return !searchZones(state.players[owner], effect).next().done
  },
  apply({ state, owner, effect }) {
    const player = state.players[owner]

    for (const { pile, candidates } of searchZones(player, effect)) {
      const index = candidates.length === 1 ? 0 : randomIndex(state, candidates.length)
      const entry = candidates[index]

      if (player.hand.length >= BATTLE_RULES.handLimit) continue

      pile.splice(pile.indexOf(entry), 1)
      applyCardDiscount(entry, effect)
      player.hand.push(entry)

      return
    }

    if (effect.fallbackDraw) drawCards(state, owner, effect.fallbackDraw)
  },
}
