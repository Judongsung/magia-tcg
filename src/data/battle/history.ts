import type { DECK_MODE } from '../../constants/decks.ts'
import type { CHALLENGE_MODE } from '../../constants/battle/rules.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import type { BattleState } from '../../game/battle/types.ts'
import type { EncounterStage } from '../../game/decks/opponentRoles.ts'

const HISTORY_PREFIX = `${GAME_STORAGE_PREFIX}battle-history.`
const HISTORY_VERSION = 1

export type BattleHistoryContext =
  | { mode: typeof DECK_MODE.STANDARD }
  | { mode: typeof CHALLENGE_MODE; challengeId: string }
  | { mode: typeof DECK_MODE.ADVENTURE; runSeed: number; act: number; stage: EncounterStage }

export function saveCompletedBattle(state: BattleState, context: BattleHistoryContext) {
  if (!state.result) throw new Error('Cannot archive an unfinished battle')

  const id = crypto.randomUUID()
  const record = {
    version: HISTORY_VERSION, id, finishedAt: Date.now(), ...context,
    seed: state.seed, startingPlayer: state.startingPlayer, turn: state.turn, result: state.result,
    players: state.players.map(({ heroId, deckId }) => ({ heroId, deckId })),
    entries: state.history,
  }

  localStorage.setItem(HISTORY_PREFIX + id, JSON.stringify(record))
}
