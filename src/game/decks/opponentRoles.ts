import { ENCOUNTER_DIFFICULTY, ENCOUNTER_STAGE } from '../../constants/adventure.ts'
import { DECK_DIFFICULTY, DECK_MODE, type DeckDifficulty } from '../../constants/decks.ts'
import type { CardDefinition } from '../cards/definition.ts'
import type { OpponentDeckSource } from './definition.ts'
import { isAdventureBattleDeck, isCompleteDeck } from './rules.ts'

export type EncounterStage = (typeof ENCOUNTER_STAGE)[keyof typeof ENCOUNTER_STAGE]

export interface OpponentRoles {
  adventure: Record<EncounterStage, string>
  freeBattle: string[]
  adventureDifficulty?: Partial<Record<EncounterStage, DeckDifficulty>>
}

export function encounterDifficulty(roles: OpponentRoles, stage: EncounterStage) {
  return roles.adventureDifficulty?.[stage] ?? ENCOUNTER_DIFFICULTY[stage]
}

export function opponentDeckMode(deck: OpponentDeckSource, inFreeBattle: boolean) {
  return deck.systemOpponent || inFreeBattle ? DECK_MODE.OPPONENT : DECK_MODE.ADVENTURE
}

export function validOpponentDeck(deck: OpponentDeckSource, cards: ReadonlyMap<string, CardDefinition>, inFreeBattle: boolean) {
  return opponentDeckMode(deck, inFreeBattle) === DECK_MODE.OPPONENT
    ? isCompleteDeck(deck.cards, deck.faction, cards, DECK_MODE.OPPONENT)
    : isAdventureBattleDeck(deck.cards, deck.faction, cards)
}

export function validOpponentRoles(roles: OpponentRoles, decks: readonly OpponentDeckSource[], cards: ReadonlyMap<string, CardDefinition>) {
  const freeBattle = new Set(roles.freeBattle)
  const adventure = Object.values(ENCOUNTER_STAGE).map(stage => roles.adventure[stage])
  const byId = new Map(decks.map(deck => [deck.id, deck]))

  const boss = roles.adventure[ENCOUNTER_STAGE.BOSS]

  if (freeBattle.size !== roles.freeBattle.length || !freeBattle.has(boss) || byId.get(boss)?.difficulty !== DECK_DIFFICULTY.HELLFIRE) return false

  return [...new Set([...adventure, ...freeBattle])].every(id => {
    const deck = byId.get(id)

    return deck && validOpponentDeck(deck, cards, freeBattle.has(id))
  })
}
