import { evaluatePosition } from '../../../src/game/ai/evaluate.ts'
import { friendlyAttack, tradeLossPenalty } from '../../../src/game/ai/tempo.ts'
import { AI_SETTINGS, SEARCH_POLICY, type EvaluationWeights, type SearchPolicy } from '../../../src/constants/battle/ai.ts'
import { strategyFor, type Strategy } from '../../../src/game/ai/strategy.ts'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { chooseStandardAction, decisionOwner } from '../../../src/game/ai/strategies/standard.ts'
import { ACTION_STRATEGIES, chooseDefaultAction } from '../../../src/game/ai/strategies/index.ts'
import { decisionBudget } from '../../../src/game/ai/gameplay.ts'
import type { DeckDifficulty } from '../../../src/constants/decks.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../../src/game/battle/setup/setup.ts'
import type { BattleAction, BattleResult, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { BattleDecks } from '../../../src/game/decks/definition.ts'
import type { CardDefinition } from '../../../src/game/cards/definition.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'

export const TEMPO_PART = { ATTACK: 'friendly-attack', LOSS: 'trade-loss' } as const
export type TempoPart = typeof TEMPO_PART[keyof typeof TEMPO_PART]

const TEMPO_EVALUATORS: Record<TempoPart, typeof evaluatePosition> = {
  [TEMPO_PART.ATTACK]: (state, owner, profile, weights) => evaluatePosition(state, owner, profile, weights, undefined, friendlyAttack),
  [TEMPO_PART.LOSS]: (state, owner, profile, weights) => evaluatePosition(state, owner, profile, weights, undefined, tradeLossPenalty),
}

export function trialEvaluator(part?: TempoPart) {
  return part ? TEMPO_EVALUATORS[part] : evaluatePosition
}

export const MAX_ACTIONS = 1500

export interface MatchSetup {
  matchId: number
  deckIds: [string, string]
  seed: number
  startingPlayer: PlayerIndex
  trial?: {
    phase: string
    variant: string
    owner: PlayerIndex
    weights: Partial<EvaluationWeights>
    search?: SearchPolicy
    tempoPart?: TempoPart
    opponentSearch?: SearchPolicy
    directPolicy?: boolean
    directOpponent?: boolean
    profile?: Partial<Pick<Strategy, 'tempo' | 'swarm' | 'resource'>>
    previewLimit?: number
  }
}

export interface ActionRecord {
  matchId: number
  step: number
  turn: number
  owner: PlayerIndex
  action: BattleAction
}

export interface MatchRecord extends MatchSetup {
  turns: number
  actionCount: number
  result: BattleResult | null
  stateHash: string | null
  error?: string
  attemptedAction?: ActionRecord
}

function nextOwner(state: BattleState): PlayerIndex {
  if (state.phase === BATTLE_PHASE.MULLIGAN) return state.players[0].mulliganDone ? 1 : 0

  return decisionOwner(state)
}

function stateHash(state: BattleState) {
  // Definitions are stored in the run manifest and were never part of the replay hash.
  const { customCards: _customCards, ...position } = state

  return createHash('sha256').update(JSON.stringify(position)).digest('hex')
}

type SearchSample = (milliseconds: number, previews: number) => void

function trialDecision(state: BattleState, owner: PlayerIndex, difficulty: DeckDifficulty | undefined, trial: MatchSetup['trial'],
  weights?: EvaluationWeights, sample?: SearchSample, targetAction?: typeof chooseDefaultAction) {
  const budget = decisionBudget(difficulty)

  if (!trial) {
    const start = sample ? performance.now() : 0
    const action = chooseDefaultAction(state, owner, undefined, budget)
    sample?.(performance.now() - start, budget.used)

    return action
  }

  const isTarget = owner === trial.owner
  const search = isTarget ? trial.search : trial.opponentSearch
  const activeWeights = isTarget ? weights : undefined
  const overrides = isTarget && trial.profile

  if (overrides && search !== SEARCH_POLICY.STANDARD) throw new Error('Profile trials require standard search')

  budget.limit = trial.previewLimit ?? budget.limit
  if (isTarget ? trial.directPolicy : trial.directOpponent) {
    if (!targetAction) throw new Error('Direct policy replay requires the original model')
    const started = sample ? performance.now() : 0
    const action = targetAction(state, owner, activeWeights, budget)
    if (budget.used) throw new Error('Direct policy spent a preview')
    sample?.(performance.now() - started, budget.used)

    return action
  }
  if (!search) return chooseDefaultAction(state, owner, activeWeights, budget)

  const measure = isTarget ? sample : undefined
  const start = measure ? performance.now() : 0
  const player = state.players[owner]
  const choose = isTarget && targetAction && !trial.directOpponent ? targetAction : ACTION_STRATEGIES[search]
  const action = overrides
    ? chooseStandardAction(state, owner, activeWeights, budget, trialEvaluator(trial.tempoPart), { ...strategyFor(player.strategyId ?? player.deckId), ...overrides })
    : choose(state, owner, activeWeights, budget)

  measure?.(performance.now() - start, budget.used)

  return action
}

type SimulationSetup = MatchSetup & { customCards?: readonly CardDefinition[] }

export function simulateMatch(decks: BattleDecks, setup: SimulationSetup, limit = MAX_ACTIONS,
  sample?: SearchSample, observe?: ReplayObserver, targetAction?: typeof chooseDefaultAction) {
  const steps = matchSteps(decks, setup, limit, observe)
  const weights = setup.trial && { ...AI_SETTINGS, ...setup.trial.weights }
  let next = steps.next()
  while (!next.done) {
    const { state, owner } = next.value
    try {
      next = steps.next(trialDecision(state, owner, decks[owner].difficulty, setup.trial, weights, sample, targetAction))
    } catch (cause) {
      next = steps.throw(cause)
    }
  }

  return next.value
}

// Suspend only at the decision boundary so a batch of games can share inference.
export function* matchSteps(decks: BattleDecks, { customCards, ...setup }: SimulationSetup,
  limit = MAX_ACTIONS, observe?: ReplayObserver) {
  const actions: ActionRecord[] = []
  let state: BattleState | undefined
  let attemptedAction: ActionRecord | undefined
  let error: string | undefined

  try {
    state = createSimulationBattle(decks, setup.seed, setup.startingPlayer, customCards)
    while (!state.result) {
      if (actions.length >= limit) throw new Error(`Action limit exceeded: ${limit}`)

      const owner = nextOwner(state)
      const action: BattleAction | undefined = yield { state, owner, step: actions.length + 1 }

      if (!action) throw new Error(`No AI action for player ${owner} in ${state.phase}, turn ${state.turn}`)

      attemptedAction = { matchId: setup.matchId, step: actions.length + 1, turn: state.turn, owner, action }
      const next = applyBattleAction(state, owner, action)

      observe?.(state, attemptedAction, next)
      state = next
      actions.push(attemptedAction)
      attemptedAction = undefined
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.stack ?? cause.message : String(cause)
  }

  const match: MatchRecord = { ...setup, turns: state?.turn ?? 0, actionCount: actions.length, result: state?.result ?? null,
    stateHash: state ? stateHash(state) : null, error, attemptedAction }

  return { match, actions }
}

export type ReplayObserver = (before: BattleState, entry: ActionRecord, after: BattleState) => void

export function replayMatch(decks: BattleDecks, match: MatchRecord, actions: ActionRecord[], compareAi = false,
  observe?: ReplayObserver, customCards?: readonly CardDefinition[], targetAction?: typeof chooseDefaultAction) {
  if (actions.length !== match.actionCount) throw new Error(`Incomplete action log for match ${match.matchId}`)

  const weights = match.trial && { ...AI_SETTINGS, ...match.trial.weights }
  let state = createSimulationBattle(decks, match.seed, match.startingPlayer, customCards)

  for (const [index, entry] of actions.entries()) {
    if (entry.matchId !== match.matchId || entry.step !== index + 1 || entry.turn !== state.turn || entry.owner !== nextOwner(state)) {
      throw new Error(`Unexpected action order at step ${index + 1}`)
    }
    if (compareAi) {
      const decision = trialDecision(state, entry.owner, decks[entry.owner].difficulty, match.trial, weights, undefined, targetAction)

      if (!isDeepStrictEqual(decision, entry.action) && JSON.stringify(decision) !== JSON.stringify(entry.action)) {
        throw new Error(`AI decision differs at step ${entry.step}, turn ${state.turn}: recorded ${JSON.stringify(entry.action)}, current ${JSON.stringify(decision)}`)
      }
    }

    const next = applyBattleAction(state, entry.owner, entry.action)

    observe?.(state, entry, next)
    state = next
  }

  if (stateHash(state) !== match.stateHash || !isDeepStrictEqual(state.result, match.result) || state.turn !== match.turns) {
    throw new Error(`Final state differs for match ${match.matchId}`)
  }

  return state.result
}
