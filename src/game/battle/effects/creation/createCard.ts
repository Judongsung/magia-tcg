import { effectOwner } from '../../players.ts'
import { CARD_ZONE } from '../../../../constants/cards/effects.ts'
import { BATTLE_RULES, PLAYER_INDEX } from '../../../../constants/battle/rules.ts'
import { BATTLE_EVENT } from '../../../../constants/battle/events.ts'
import { cardSubject, recordBattleEvent } from '../../history.ts'
import { shuffle } from '../../random.ts'
import type { BattleCard, EffectCard } from '../../types.ts'
import type { EffectContext, EffectHandler } from '../types.ts'

export function addCreatedCards({ state, owner, effect, result }: EffectContext, makeEntry: (instanceId: number) => BattleCard) {
  const created: EffectCard[] = []
  const recipient = effectOwner(owner, effect.side)
  const player = state.players[recipient]

  for (let i = 0; i < (effect.amount ?? 1); i++) {
    const entry = makeEntry(state.nextInstanceId++)

    created.push({ owner: recipient, instanceId: entry.instanceId, cardId: entry.cardId })
    if (effect.zone === CARD_ZONE.DECK) {
      player.deck.push(entry)
      if (effect.shuffle) shuffle(state, player.deck)
    } else if (effect.zone === CARD_ZONE.HAND) {
      const pile = player.hand.length < BATTLE_RULES.HAND_LIMIT ? player.hand : player.graveyard

      if (pile === player.hand && effect.discardAtTurnEnd) entry.discardAtTurnEnd = true
      pile.push(entry)
    } else throw new Error(`Unsupported creation zone '${effect.zone}'`)
  }
  if (!created.length) return

  if (result.createdCards) result.createdCards.push(...created)
  else result.createdCards = created

  if (effect.zone !== CARD_ZONE.DECK) return

  const targets = recipient === PLAYER_INDEX.PLAYER
    ? [...new Map(created.map(card => [card.cardId, card])).values()].map(card => cardSubject(recipient, card))
    : undefined

  recordBattleEvent(state, recipient, { kind: BATTLE_EVENT.CREATE_IN_DECK, amount: created.length }, { targets })
}

export const createCard = {
  apply(context) {
    addCreatedCards(context, instanceId => ({ cardId: context.effect.cardId!, instanceId }))
  },
} satisfies EffectHandler
