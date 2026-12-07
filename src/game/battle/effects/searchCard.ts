import { CARD_ZONE } from '../../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { cardsById } from '../../../data/cards/index.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { emptySlots, unitPlacementSlots, usesWholeBoard } from '../board/board.ts'
import { matchesCard } from '../resolution/conditions.ts'
import { randomIndex } from '../random.ts'
import { drawCards } from '../turn/drawCards.ts'
import type { BattlePlayer, BattleState, PlayerIndex } from '../types.ts'
import { moveCard, pileName } from '../board/zones.ts'
import { statBuffGain } from '../values.ts'
import { addCardStatBonus } from './buff.ts'
import type { EffectHandler } from './types.ts'

function* candidates(player: BattlePlayer, effect: CardEffect) {
  for (const zone of effect.fromZones ?? []) {
    if (!pileName(zone)) throw new Error(`Unknown search zone '${zone}'`)

    const found = player[zone].filter(entry => {
      if (effect.cardId && entry.cardId !== effect.cardId) return false
      if (effect.cardIds && !effect.cardIds.includes(entry.cardId)) return false

      const card = cardsById.get(entry.cardId)!

      if (effect.to === CARD_ZONE.BOARD && usesWholeBoard(card) && !unitPlacementSlots(player, card).length) return false

      return matchesCard(card, effect.filter)
    })

    if (found.length) yield found
  }
}

function* searchGroups(player: BattlePlayer, effect: CardEffect) {
  if (!effect.combineSearchZones) {
    yield* candidates(player, effect)

    return
  }

  const fromZones = [...new Set(effect.fromZones)].filter(zone =>
    zone !== effect.to && (zone !== CARD_ZONE.EXILE || effect.allowExileRecovery))
  const pool = [...candidates(player, { ...effect, fromZones })].flat()

  if (pool.length) yield pool
}

function moveFoundCard(state: BattleState, owner: PlayerIndex, effect: CardEffect, excluded?: number[]) {
  const player = state.players[owner]

  if (excluded?.length && !effect.replaceIfBoardFull && !emptySlots(player).length) return

  for (const group of searchGroups(player, effect)) {
    const found = excluded ? group.filter(entry => !excluded.includes(entry.instanceId)) : group

    if (!found.length) continue

    const entry = found[found.length === 1 ? 0 : randomIndex(state, found.length)]

    if (moveCard(state, owner, entry.instanceId, effect)) return entry
  }
}

export const searchCard: EffectHandler = {
  canPlay(state, owner, effect) {
    if (effect.optionalTarget) return true

    const player = state.players[owner]
    const found = !searchGroups(player, effect).next().done

    if (!found) return Boolean(effect.fallbackDraw)

    return effect.to !== CARD_ZONE.BOARD || Boolean(emptySlots(player).length || effect.replaceIfBoardFull)
  },
  apply({ state, owner, effect, path, context }) {
    if (effect.optionalTarget && effect.to === CARD_ZONE.BOARD && !effect.replaceIfBoardFull && !emptySlots(state.players[owner]).length) return

    const amount = effect.amount ?? 1
    const searchedCardIds = context?.searchedCardIds

    for (let moved = 0; moved < amount; moved++) {
      const entry = moveFoundCard(state, owner, effect, searchedCardIds)

      if (!entry) {
        if (moved === 0 && !searchedCardIds?.length && effect.fallbackDraw) drawCards(state, owner, effect.fallbackDraw)

        return
      }
      if (effect.to !== CARD_ZONE.BOARD) {
        if (effect.to === CARD_ZONE.HAND && effect.handStatBonus && cardsById.get(entry.cardId)?.type === CARD_TYPES.UNIT) {
          const { attack, health } = effect.handStatBonus

          addCardStatBonus(entry, statBuffGain(state, owner, attack, health))
        }

        continue
      }
      if (amount === 1) return

      // Resume only after the pending summon has been placed.
      return {
        effects: [{ ...effect, amount: amount - 1 }],
        path,
        context: { ...context, searchedCardIds: [...searchedCardIds ?? [], entry.instanceId] },
      }
    }
  },
}
