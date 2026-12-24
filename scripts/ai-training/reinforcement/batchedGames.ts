import { join } from 'node:path'
import { chooseDefaultAction, decisionBudget } from '../../../src/game/ai/gameplay.ts'
import type { BattleDecks } from '../../../src/game/decks/definition.ts'
import { matchSteps, type MatchSetup, type MatchRecord, type ActionRecord } from '../../ai-simulation/matches/match.ts'
import { checkpoint } from '../selfplay/game.ts'
import { decisionRandom } from '../selfplay/turn.ts'
import { episodeSampler, type Trajectory } from './trajectory.ts'
import { type directml, MODEL } from './inference.ts'
import { OPPONENT } from './policySchedule.ts'

export type RecordedGame = { index: number; match: MatchRecord; actions: ActionRecord[]; record: Trajectory }
type Game = {
  decks: BattleDecks
  samplingSeed: number
  opponent: typeof OPPONENT[keyof typeof OPPONENT]
  setup: MatchSetup & { trial: NonNullable<MatchSetup['trial']> }
}

const MAX_ACTIVE = 64
const BATCHES_IN_FLIGHT = 3

export async function runBatched(directory: string, server: ReturnType<typeof directml>, batch: number, games: number,
  gameAt: (index: number) => Game, onGame: (game: RecordedGame) => void, temperature: number) {
  const boundary = { checks: 0, changed: 0, maxError: 0 }
  const sampler = (name: string) => episodeSampler(checkpoint(join(directory, name)).model, temperature, boundary)
  const learner = sampler('policy.json')
  const opponents = new Map<string, ReturnType<typeof sampler>>()

  async function play(index: number) {
    const { decks, opponent, samplingSeed, setup } = gameAt(index)
    const current = server.scorer(MODEL.CURRENT, setup.matchId)
    const rng = decisionRandom(samplingSeed, setup.startingPlayer)
    const episode = learner(rng)
    const key = opponent === OPPONENT.PRIOR ? MODEL.PRIOR : MODEL.REFERENCE
    const predict = server.scorer(key)
    let other: ReturnType<typeof learner> | undefined
    const steps = matchSteps(decks, setup)
    let turn = steps.next()
    while (!turn.done) {
      const { state, owner, step } = turn.value
      if (owner === setup.trial.owner || opponent === OPPONENT.SELF) {
        turn = steps.next(await episode.chooseBatched(state, owner, step, current))
      } else if (opponent === OPPONENT.BEAM) {
        turn = steps.next(chooseDefaultAction(state, owner, undefined, decisionBudget(decks[owner].difficulty)))
      } else {
        if (!other) {
          const start = opponents.get(key) ?? sampler(key + '.json')
          opponents.set(key, start)
          other = start(rng)
        }
        turn = steps.next(await other.chooseBatched(state, owner, step, predict, true))
      }
    }
    const { match, actions } = turn.value
    if (match.error || !match.result) throw new Error(match.error ?? 'Unfinished game ' + index)

    return { index, match, actions, record: episode.finish(match.result.winner) }
  }

  await runLanes(server, batch, games, async index => onGame(await play(index)))

  return { ...server.stats, boundary }
}

export async function runLanes(server: ReturnType<typeof directml>, batch: number, games: number,
  run: (index: number) => Promise<void>) {
  let next = 0

  async function lane() {
    while (next < games) {
      await run(next++)
    }
  }

  try {
    const active = Math.min(MAX_ACTIVE, batch * BATCHES_IN_FLIGHT, games)
    await Promise.all(Array.from({ length: active }, lane))
  } catch (error) {
    next = games
    server.abort(error instanceof Error ? error : new Error(String(error)))
    throw error
  }
}
