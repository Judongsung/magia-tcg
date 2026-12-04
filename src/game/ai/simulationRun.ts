import type { FIRST, SIMULATION_MESSAGE, SIMULATION_OUTCOME, SIMULATION_STATUS } from '../../constants/aiSimulation.ts'
import type { DeckDifficulty } from '../../constants/decks.ts'
import type { CardDraft } from '../../data/workshop/cardDraft.ts'
import type { HeroDraft } from '../../data/workshop/heroDraft.ts'
import type { BattleResult } from '../battle/types.ts'
import type { UserDeck } from '../decks/definition.ts'

export interface SimulationSchedule {
  target: string
  targetName?: string
  targetDifficulty?: DeckDifficulty
  opponents: string[]
  seeds: number[]
  first: (typeof FIRST)[keyof typeof FIRST]
}

export interface LocalSimulationTarget {
  deck: Pick<UserDeck, 'heroId' | 'userName' | 'cards'>
  workshopCards?: CardDraft[]
  workshopHero?: HeroDraft
}

export interface SimulationGame {
  matchId: number
  opponent: string
  seed: number
  targetStarts: boolean
  turns: number
  outcome: (typeof SIMULATION_OUTCOME)[keyof typeof SIMULATION_OUTCOME]
  reason?: BattleResult['reason']
  error?: string
}

export interface SimulationRun {
  id: string
  status: (typeof SIMULATION_STATUS)[keyof typeof SIMULATION_STATUS]
  schedule: SimulationSchedule
  games: SimulationGame[]
  directory?: string
  error?: string
}

export interface SimulationHistoryEntry {
  id: string
  startedAt: string
  commit: string
  schedule: SimulationSchedule
}

export interface ArchivedSimulationRun extends SimulationRun {
  startedAt: string
  commit: string
}

export type SimulationMessage =
  | { type: typeof SIMULATION_MESSAGE.LOG; directory: string }
  | { type: typeof SIMULATION_MESSAGE.MATCH; game: SimulationGame }
  | { type: typeof SIMULATION_MESSAGE.DONE; stopped: boolean }
