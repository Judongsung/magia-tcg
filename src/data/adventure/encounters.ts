import { ENCOUNTER_STAGE } from '../../constants/adventure.ts'
import type { OpponentDeckSource } from '../../game/decks/definition.ts'
import { encounterDifficulty, type EncounterStage } from '../../game/decks/opponentRoles.ts'
import type { DeckDifficulty } from '../../constants/decks.ts'
import { deckSize } from '../../game/decks/rules.ts'
import { opponentDecks, opponentRoles } from '../decks/opponents.ts'

export type AdventureEncounter = {
  stage: EncounterStage
  maxHealth: number
  difficulty?: DeckDifficulty
} & (
  | { presetId: string; deckSize: number; priorityCards?: readonly string[]; deck?: never }
  | { deck: OpponentDeckSource; presetId?: never; deckSize?: never; priorityCards?: never }
)

export const ACT_ONE_HEALTH = {
  [ENCOUNTER_STAGE.FIRST_BATTLE]: 15,
  [ENCOUNTER_STAGE.SECOND_BATTLE]: 20,
  [ENCOUNTER_STAGE.ELITE]: 25,
  [ENCOUNTER_STAGE.BOSS]: 30,
} as const

export const ACT_ONE_ENCOUNTERS: readonly AdventureEncounter[] = Object.values(ENCOUNTER_STAGE).map(stage => {
  const deckId = opponentRoles.adventure[stage]
  const deck = opponentDecks.find(deck => deck.id === deckId)
  const maxHealth = ACT_ONE_HEALTH[stage]
  const difficulty = encounterDifficulty(opponentRoles, stage)

  if (!deck) throw new Error(`Unknown adventure opponent: ${stage} · ${deckId}`)
  if (stage === ENCOUNTER_STAGE.BOSS) return { stage, maxHealth, difficulty, presetId: deck.id, deckSize: deckSize(deck.cards) }

  return { stage, maxHealth, difficulty, deck }
})
