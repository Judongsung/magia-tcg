import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import type { CardEffect } from '../../../cards/definition.ts'
import { emptySlots, unitPlacementSlots, usesWholeBoard } from '../../board/board.ts'
import { matchesCard } from '../../resolution/conditions.ts'
import { randomIndex } from '../../random.ts'
import type { BattlePlayer, BattleState, EffectResult, PlayerIndex } from '../../types.ts'
import { moveCard, pileName } from '../../board/zones.ts'
import type { EffectHandler } from '../types.ts'

function* candidates(state: BattleState, player: BattlePlayer, effect: CardEffect) {
  for (const zone of effect.fromZones ?? []) {
    if (!pileName(zone)) throw new Error(`Unknown search zone '${zone}'`)

    const found = player[zone].filter(entry => {
      if (effect.cardId && entry.cardId !== effect.cardId) return false
      if (effect.cardIds && !effect.cardIds.includes(entry.cardId)) return false

      const card = battleCards(state).get(entry.cardId)!

      if (effect.to === CARD_ZONE.BOARD && usesWholeBoard(card) && !unitPlacementSlots(state, player, card).length) return false

      return matchesCard(card, effect.filter)
    })

    if (found.length) yield found
  }
}

export function* searchGroups(state: BattleState, player: BattlePlayer, effect: CardEffect) {
  if (!effect.combineSearchZones) {
    yield* candidates(state, player, effect)

    return
  }

  const fromZones = [...new Set(effect.fromZones)].filter(zone =>
    zone !== effect.to && (zone !== CARD_ZONE.EXILE || effect.allowExileRecovery))
  const pool = [...candidates(state, player, { ...effect, fromZones })].flat()

  if (pool.length) yield pool
}

function moveFoundCard(state: BattleState, owner: PlayerIndex, effect: CardEffect, result: EffectResult, sourceId: number, excluded?: number[]) {
  const player = state.players[owner]

  if (excluded?.length && !effect.replaceIfBoardFull && !emptySlots(state, player).length) return

  for (const group of searchGroups(state, player, effect)) {
    const found = excluded || effect.excludeSource
      ? group.filter(entry => !excluded?.includes(entry.instanceId) && !(effect.excludeSource && entry.instanceId === sourceId))
      : group

    if (!found.length) continue

    const entry = found[found.length === 1 ? 0 : randomIndex(state, found.length)]

    if (moveCard(state, owner, entry.instanceId, effect, result)) return entry
  }
}

export const searchCard: EffectHandler = {
  canPlay(state, owner, effect) {
    if (effect.optionalTarget) return true

    const player = state.players[owner]
    const found = !searchGroups(state, player, effect).next().done

    if (!found) return false

    return effect.to !== CARD_ZONE.BOARD || Boolean(emptySlots(state, player).length || effect.replaceIfBoardFull)
  },
  apply({ state, owner, source, effect, path, context, result }) {
    if (effect.optionalTarget && effect.to === CARD_ZONE.BOARD && !effect.replaceIfBoardFull && !emptySlots(state, state.players[owner]).length) return

    const amount = effect.amount ?? 1
    const searchedCardIds = context?.searchedCardIds

    for (let moved = 0; moved < amount; moved++) {
      const entry = moveFoundCard(state, owner, effect, result, source.instanceId, searchedCardIds)

      if (!entry) return
      if (effect.to !== CARD_ZONE.BOARD) continue
      if (amount === 1) return

      // Resume only after the pending summon has been placed.
      return {
        resume: true, effects: [{ ...effect, amount: amount - 1 }],
        path,
        context: { ...context, searchedCardIds: [...searchedCardIds ?? [], entry.instanceId] },
      }
    }
  },
}
