import { BATTLE_EVENT } from '../../constants/battle/events.ts'
import { BATTLE_FIELD } from '../../constants/battle/rules.ts'
import { officialCardsById } from '../../catalog/cards/index.ts'
import type { CardDefinition } from '../cards/definition.ts'
import type { BattleAction, BattleLogEntry, PlayerIndex } from '../battle/types.ts'

export type DeckClue = { cardId: string } | { concealedCost: number }

// Instance IDs are used only for provenance and deduplication. The estimator receives no IDs.
type CardTokens = readonly { instanceId: number }[]

export function observeDeck(player: { deck: CardTokens; hand: CardTokens }, side: PlayerIndex,
  cards: ReadonlyMap<string, CardDefinition> = officialCardsById) {
  const startingInstances = new Set([...player.deck, ...player.hand].map(entry => entry.instanceId))
  const seen = new Map<number, DeckClue>()

  return {
    record(actor: PlayerIndex, action: BattleAction, events: readonly BattleLogEntry[]) {
      let changed = false

      for (const event of events) {
        if (event.owner !== side) continue
        if (event.kind === BATTLE_EVENT.PLAY && actor === side && BATTLE_FIELD.INSTANCE_ID in action) {
          const id = action.instanceId

          if (!startingInstances.has(id) || seen.has(id)) continue
          if (event.concealedCost === undefined && cards.get(event.cardId)?.collectible === false) continue
          seen.set(id, event.concealedCost === undefined ? { cardId: event.cardId } : { concealedCost: event.concealedCost })
          changed = true
        } else if (event.kind === BATTLE_EVENT.REVEAL) {
          const clue = seen.get(event.instanceId)

          if (!clue || BATTLE_FIELD.CARD_ID in clue) continue
          if (cards.get(event.cardId)?.collectible === false) seen.delete(event.instanceId)
          else seen.set(event.instanceId, { cardId: event.cardId })
          changed = true
        }
      }

      return changed
    },
    clues: () => [...seen.values()],
  }
}
