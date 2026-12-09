import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { AI_SETTINGS, type SearchPolicy } from '../../../src/constants/battle/ai.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { ACTION_STRATEGIES } from '../../../src/game/ai/strategies/index.ts'
import { decisionOwner } from '../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { MAX_ACTIONS, type ReplayObserver } from '../matches/match.ts'
import type { Weights } from './search.ts'

const CASES_DIRECTORY = new URL('./cases/', import.meta.url)
export const TACTICAL_LOG = {
  TRAINING: 'tactical-training.jsonl', KNOWN: 'tactical-known-holdout.jsonl', UNSEEN: 'tactical-unseen-holdout.jsonl',
} as const

export interface TacticalCase {
  firstStep: number
  state: BattleState
  winningLine: BattleAction[]
}

type TurnResult = { won: boolean; actions: BattleAction[] }
type Position = { example: TacticalCase; measuredSeed?: number; results: Map<string, TurnResult> }

function isOwnTurn(state: BattleState, owner: PlayerIndex, turn: number) {
  return !state.result && state.phase === BATTLE_PHASE.PLAYING && state.turn === turn && state.active === owner
}

// Keep the first ordinary decision and the entire winning line, including forced opponent choices.
export function observeWinningTurn(owner: PlayerIndex, save: (example: TacticalCase) => void): ReplayObserver {
  let start: TacticalCase | undefined

  return (before, entry, after) => {
    if (!isOwnTurn(before, owner, before.turn)) {
      start = undefined

      return
    }
    if (start?.state.turn !== before.turn) {
      if (before.pendingSummon || before.pendingChoice) return

      start = { firstStep: entry.step, state: { ...before, history: [] }, winningLine: [] }
    }
    start.winningLine.push(entry.action)
    if (after.result?.winner === owner) save(start)
  }
}

export function verifyWitness(example: TacticalCase) {
  const { firstStep, winningLine, state } = example

  if (!state || !Number.isSafeInteger(firstStep) || firstStep < 1 || !Array.isArray(winningLine) ||
    !winningLine.length || winningLine.length > MAX_ACTIONS) throw new Error('Invalid tactical case or missing winning line')

  let position = state

  for (const action of winningLine) {
    if (!isOwnTurn(position, state.active, state.turn)) throw new Error('Winning line left the original decision turn')

    position = applyBattleAction(position, decisionOwner(position), action)
  }
  if (position.result?.winner !== state.active) throw new Error('Recorded tactical line no longer wins')
}

export class TacticalSuite {
  private readonly positions = new Map<string, Position>()
  private readonly saved = new Set<string>()
  private readonly strategy: SearchPolicy
  private readonly opponentStrategy: SearchPolicy
  private readonly log: string
  private readonly training: boolean

  constructor(strategy: SearchPolicy, log: string, training: boolean, opponentStrategy = strategy) {
    this.strategy = strategy
    this.opponentStrategy = opponentStrategy
    this.log = log
    this.training = training

    writeFileSync(log, '')
  }

  add(example: TacticalCase, measuredSeed?: number) {
    const id = createHash('sha256').update(JSON.stringify(example.state)).digest('hex')

    if (this.positions.has(id)) return

    verifyWitness(example)
    this.positions.set(id, { example, measuredSeed, results: new Map() })
  }

  loadTrainingCases(holdout: readonly number[], previousLog?: string) {
    const excludedSeeds = new Set<number>()
    const add = (example: TacticalCase) => {
      if (holdout.includes(example.state.seed)) {
        excludedSeeds.add(example.state.seed)

        return
      }

      this.add(example)
    }

    for (const name of readdirSync(CASES_DIRECTORY).sort()) {
      add(JSON.parse(readFileSync(new URL(name, CASES_DIRECTORY), 'utf8')))
    }
    if (previousLog) {
      for (const line of readFileSync(previousLog, 'utf8').split(/\r?\n/).filter(Boolean)) {
        const row = JSON.parse(line)

        if (row.training !== true) throw new Error('Only a training tactical log can be reused for search')

        add(row.example)
      }
    }

    return [...excludedSeeds]
  }

  private play(position: Position, weights: Weights): TurnResult {
    const key = JSON.stringify(weights)
    const cached = position.results.get(key)

    if (cached) return cached

    const start = position.example.state
    const owner = start.active
    const evaluation = { ...AI_SETTINGS, ...weights }
    const actions: BattleAction[] = []
    let state = start

    while (isOwnTurn(state, owner, start.turn)) {
      if (actions.length >= MAX_ACTIONS) throw new Error(`Tactical action limit at seed ${start.seed}, turn ${start.turn}`)

      const budget = { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }
      const actor = decisionOwner(state)
      const policy = actor === owner ? this.strategy : this.opponentStrategy
      const action = ACTION_STRATEGIES[policy](state, actor, actor === owner ? evaluation : undefined, budget)

      if (!action) throw new Error(`Missing tactical action at seed ${start.seed}, turn ${start.turn}`)

      state = applyBattleAction(state, actor, action)
      actions.push(action)
    }
    const result = { won: state.result?.winner === owner, actions }

    position.results.set(key, result)

    return result
  }

  compare(center: Weights, candidate: Weights, seeds: readonly number[]) {
    const regressions: string[] = []
    let tested = 0
    let baselineWins = 0
    let candidateWins = 0

    for (const [id, position] of this.positions) {
      if (position.measuredSeed !== undefined && !seeds.includes(position.measuredSeed)) continue

      const before = this.play(position, center)
      const after = this.play(position, candidate)

      tested++
      baselineWins += Number(before.won)
      candidateWins += Number(after.won)
      if (!before.won || after.won) continue

      regressions.push(id)
      if (this.saved.has(id)) continue

      const example = { ...position.example, winningLine: before.actions }
      const record = { id, training: this.training, strategy: this.strategy, opponentStrategy: this.opponentStrategy,
        center, candidate, example, missedLine: after.actions }

      appendFileSync(this.log, JSON.stringify(record) + '\n')
      this.saved.add(id)
    }

    return { tested, baselineWins, candidateWins, regressions }
  }
}
