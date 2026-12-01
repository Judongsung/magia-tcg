import { ENCOUNTER_STAGE } from '../../constants/adventure.ts'
import { DECK_MODE } from '../../constants/decks.ts'
import type { CardDefinition } from '../cards/definition.ts'
import type { OpponentDeckSource } from './definition.ts'
import { isAdventureBattleDeck, isCompleteDeck } from './rules.ts'

export type EncounterStage = (typeof ENCOUNTER_STAGE)[keyof typeof ENCOUNTER_STAGE]

export interface OpponentRoles {
  adventure: Record<EncounterStage, string>
  hellfire: string[]
}

export function opponentDeckMode(deck: OpponentDeckSource, hellfire: boolean) {
  return deck.systemOpponent || hellfire ? DECK_MODE.OPPONENT : DECK_MODE.ADVENTURE
}

export function validOpponentDeck(deck: OpponentDeckSource, cards: ReadonlyMap<string, CardDefinition>, hellfire: boolean) {
  return opponentDeckMode(deck, hellfire) === DECK_MODE.OPPONENT
    ? isCompleteDeck(deck.cards, deck.faction, cards, DECK_MODE.OPPONENT)
    : isAdventureBattleDeck(deck.cards, deck.faction, cards)
}

export function validOpponentRoles(roles: OpponentRoles, decks: readonly OpponentDeckSource[], cards: ReadonlyMap<string, CardDefinition>) {
  const hellfire = new Set(roles.hellfire)
  const adventure = Object.values(ENCOUNTER_STAGE).map(stage => roles.adventure[stage])
  const byId = new Map(decks.map(deck => [deck.id, deck]))

  if (hellfire.size !== roles.hellfire.length || !hellfire.has(roles.adventure[ENCOUNTER_STAGE.BOSS])) return false

  return [...new Set([...adventure, ...hellfire])].every(id => {
    const deck = byId.get(id)

    return deck && validOpponentDeck(deck, cards, hellfire.has(id))
  })
}
