import { DECK_MODE } from '../../constants/decks.ts'
import { CHALLENGE_MODE } from '../../constants/battle/rules.ts'
import { BATTLE_HISTORY_LIMIT_PER_MODE, GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import type { BattleState } from '../../game/battle/types.ts'
import type { EncounterStage } from '../../game/decks/opponentRoles.ts'

const HISTORY_PREFIX = `${GAME_STORAGE_PREFIX}battle-history.`
const HISTORY_VERSION = 1

export type BattleHistoryContext =
  | { mode: typeof DECK_MODE.STANDARD }
  | { mode: typeof CHALLENGE_MODE; challengeId: string }
  | { mode: typeof DECK_MODE.ADVENTURE; runSeed: number; act: number; stage: EncounterStage }

const HISTORY_MODES = new Set<string>([DECK_MODE.STANDARD, CHALLENGE_MODE, DECK_MODE.ADVENTURE])

function trimBattleHistory(storage: Storage, newestId: string) {
  const modes = new Map<string, { key: string; finishedAt: number }[]>()

  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (!key?.startsWith(HISTORY_PREFIX)) continue

    const raw = storage.getItem(key)
    if (raw === null) continue

    try {
      const record = JSON.parse(raw)
      if (record?.version !== HISTORY_VERSION || !HISTORY_MODES.has(record.mode)
        || key !== HISTORY_PREFIX + record.id || !Number.isSafeInteger(record.finishedAt)) continue

      const records = modes.get(record.mode) ?? []
      records.push({ key, finishedAt: record.finishedAt })
      modes.set(record.mode, records)
    } catch (error) {
      console.error('Could not read battle history for retention', key, error)
    }
  }

  const newestKey = HISTORY_PREFIX + newestId
  for (const records of modes.values()) {
    records.sort((a, b) => b.finishedAt - a.finishedAt || Number(b.key === newestKey) - Number(a.key === newestKey)
      || a.key.localeCompare(b.key))
    for (const entry of records.slice(BATTLE_HISTORY_LIMIT_PER_MODE)) storage.removeItem(entry.key)
  }
}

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
  trimBattleHistory(localStorage, id)
}
