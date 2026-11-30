import { CARD_ZONE } from '../../../constants/cards/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { emptySlots } from '../board/board.ts'
import { applyCardDiscount } from '../cardCost.ts'
import { matchesCard } from '../resolution/conditions.ts'
import { randomIndex } from '../random.ts'
import { drawCards } from '../turn/drawCards.ts'
import type { BattlePlayer } from '../types.ts'
import { moveCard, pileName } from '../board/zones.ts'
import type { EffectHandler } from './types.ts'

function* candidates(player: BattlePlayer, effect: CardEffect) {
  for (const zone of effect.fromZones ?? []) {
    if (!pileName(zone)) throw new Error(`Unknown search zone '${zone}'`)

    const found = player[zone].filter(entry => (!effect.cardId || entry.cardId === effect.cardId)
      && (!effect.cardIds || effect.cardIds.includes(entry.cardId)) && matchesCard(cardsById.get(entry.cardId)!, effect.filter))

    if (found.length) yield found
  }
}

export const searchCard: EffectHandler = {
  canPlay(state, owner, effect) {
    const player = state.players[owner]
    const found = !candidates(player, effect).next().done

    if (!found) return Boolean(effect.fallbackDraw)

    return effect.to !== CARD_ZONE.BOARD || Boolean(emptySlots(player).length || effect.replaceIfBoardFull)
  },
  apply({ state, owner, effect }) {
    for (const found of candidates(state.players[owner], effect)) {
      const entry = found[found.length === 1 ? 0 : randomIndex(state, found.length)]

      if (moveCard(state, owner, entry.instanceId, effect)) {
        applyCardDiscount(entry, effect)

        return
      }
    }

    if (effect.fallbackDraw) drawCards(state, owner, effect.fallbackDraw)
  },
}
