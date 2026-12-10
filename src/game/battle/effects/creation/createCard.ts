import { effectOwner } from '../../players.ts'
import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import type { CardEffect } from '../../../cards/definition.ts'
import { shuffle } from '../../random.ts'
import type { BattleCard, BattleState, EffectResult, PlayerIndex } from '../../types.ts'
import type { EffectHandler } from '../types.ts'

export function addCreatedCards(state: BattleState, owner: PlayerIndex, effect: CardEffect,
  makeEntry: (instanceId: number) => BattleCard, result?: EffectResult) {
  const recipient = effectOwner(owner, effect.side)
  const player = state.players[recipient]

  for (let i = 0; i < (effect.amount ?? 1); i++) {
    const entry = makeEntry(state.nextInstanceId++)

    if (result) (result.createdCards ??= []).push({ owner: recipient, instanceId: entry.instanceId, cardId: entry.cardId })
    if (effect.zone === CARD_ZONE.DECK) {
      player.deck.push(entry)
      if (effect.shuffle) shuffle(state, player.deck)
    } else if (effect.zone === CARD_ZONE.HAND) {
      const pile = player.hand.length < BATTLE_RULES.HAND_LIMIT ? player.hand : player.graveyard

      pile.push(entry)
    } else throw new Error(`Unsupported creation zone '${effect.zone}'`)
  }
}

export const createCard = {
  apply({ state, owner, effect, result }) {
    addCreatedCards(state, owner, effect, instanceId => ({ cardId: effect.cardId!, instanceId }), result)
  },
} satisfies EffectHandler
