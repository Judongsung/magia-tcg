import { AI_SETTINGS, SEARCH_POLICY, type EvaluationWeights, type SearchPolicy } from '../../src/constants/battle/ai.ts'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { chooseStandardAction, decisionOwner } from '../../src/game/ai/standard.ts'
import { chooseBeamAction } from '../../src/game/ai/beam.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../src/game/battle/setup.ts'
import type { BattleAction, BattleResult, BattleState, PlayerIndex } from '../../src/game/battle/types.ts'
import type { BattleDecks } from '../../src/game/decks/definition.ts'
import { BATTLE_PHASE } from '../../src/constants/battle/rules.ts'

export const MAX_ACTIONS = 1500

export interface MatchSetup {
  matchId: number
  deckIds: [string, string]
  seed: number
  startingPlayer: PlayerIndex
  trial?: { phase: string; variant: string; owner: PlayerIndex; weights: Partial<EvaluationWeights>; search?: SearchPolicy; previewLimit?: number }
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
  return createHash('sha256').update(JSON.stringify(state)).digest('hex')
}

type SearchSample = (milliseconds: number, previews: number) => void

const SEARCH_HANDLERS = {
  [SEARCH_POLICY.STANDARD]: chooseStandardAction,
  [SEARCH_POLICY.BEAM]: chooseBeamAction,
  [SEARCH_POLICY.FOLLOWUPS]: chooseBeamAction,
  [SEARCH_POLICY.SAMPLING]: chooseBeamAction,
}

function trialDecision(state: BattleState, owner: PlayerIndex, trial: MatchSetup['trial'], weights?: EvaluationWeights, sample?: SearchSample) {
  if (!trial || owner !== trial.owner) return chooseStandardAction(state, owner)
  if (!trial.search) return chooseStandardAction(state, owner, weights)

  const budget = { limit: trial.previewLimit ?? AI_SETTINGS.MAX_PREVIEWS, used: 0 }
  const start = sample ? performance.now() : 0
  const action = SEARCH_HANDLERS[trial.search](state, owner, weights, budget, trial.search)

  sample?.(performance.now() - start, budget.used)

  return action
}

export function simulateMatch(decks: BattleDecks, setup: MatchSetup, limit = MAX_ACTIONS, sample?: SearchSample) {
  const actions: ActionRecord[] = []
  let state: BattleState | undefined
  let attemptedAction: ActionRecord | undefined
  let error: string | undefined

  const weights = setup.trial && { ...AI_SETTINGS, ...setup.trial.weights }

  try {
    state = createSimulationBattle(decks, setup.seed, setup.startingPlayer)
    while (!state.result) {
      if (actions.length >= limit) throw new Error(`Action limit exceeded: ${limit}`)

      const owner = nextOwner(state)
      const action = trialDecision(state, owner, setup.trial, weights, sample)

      if (!action) throw new Error(`No AI action for player ${owner} in ${state.phase}, turn ${state.turn}`)

      attemptedAction = { matchId: setup.matchId, step: actions.length + 1, turn: state.turn, owner, action }
      state = applyBattleAction(state, owner, action)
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

export function replayMatch(decks: BattleDecks, match: MatchRecord, actions: ActionRecord[], compareAi = false, observe?: ReplayObserver) {
  if (actions.length !== match.actionCount) throw new Error(`Incomplete action log for match ${match.matchId}`)

  const weights = match.trial && { ...AI_SETTINGS, ...match.trial.weights }
  let state = createSimulationBattle(decks, match.seed, match.startingPlayer)

  for (const [index, entry] of actions.entries()) {
    if (entry.matchId !== match.matchId || entry.step !== index + 1 || entry.turn !== state.turn || entry.owner !== nextOwner(state)) {
      throw new Error(`Unexpected action order at step ${index + 1}`)
    }
    if (compareAi) {
      const decision = trialDecision(state, entry.owner, match.trial, weights)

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
