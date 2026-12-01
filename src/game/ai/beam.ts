import { AI_SETTINGS, BEAM_SETTINGS, SEARCH_POLICY, type EvaluationWeights, type SearchPolicy } from '../../constants/battle/ai.ts'
import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_PHASE } from '../../constants/battle/rules.ts'
import { actionAt, actionGroupSize, actionIndex, battleActionGroups } from '../battle/actions.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../battle/types.ts'
import { evaluatePosition } from './evaluate.ts'
import { chooseMulligan } from './mulligan.ts'
import { planningPosition } from './planning.ts'
import { decisionOwner, holdsPosition, searchPreviews, shortlist, winningHeroAttack, type PreviewBudget } from './search.ts'
import { strategyFor } from './strategy.ts'
import { sampleCandidates } from './sampleCandidates.ts'

const LEAF = { COMPLETE: 'complete', OPEN: 'open', INTERRUPTED: 'interrupted' } as const
type Visit = (first: BattleAction, action: BattleAction, depth: number, leaf: typeof LEAF[keyof typeof LEAF], score: number) => void

interface Branch {
  depth: number
  state: BattleState
  first?: BattleAction
  score: number
}

function selectableGroups(state: BattleState, owner: PlayerIndex) {
  const defenders = new Set(state.players[owner].board.flatMap(unit => unit && holdsPosition(unit) ? [unit.instanceId] : []))

  return [...battleActionGroups(state, owner, action => action.type !== BATTLE_ACTION.SURRENDER &&
    (action.type !== BATTLE_ACTION.ATTACK || !defenders.has(action.attackerId)))].filter(group => actionGroupSize(group))
}

// Six placements of a single minion should not displace every other opening from the beam.
function nextFrontier(branches: Branch[]) {
  const seen = new Set<string>()
  const distinct: Branch[] = []
  const rest: Branch[] = []

  branches.sort((a, b) => b.score - a.score)
  for (const branch of branches) {
    const action = branch.first!
    const source = BATTLE_FIELD.INSTANCE_ID in action ? action.instanceId : BATTLE_FIELD.ATTACKER_ID in action ? action.attackerId : ''
    const key = `${action.type}:${source}`

    if (seen.has(key)) rest.push(branch)
    else {
      distinct.push(branch)
      seen.add(key)
    }
  }

  return [...distinct, ...rest].slice(0, BEAM_SETTINGS.WIDTH)
}

export function chooseBeamAction(state: BattleState, owner: PlayerIndex, weights: EvaluationWeights = AI_SETTINGS,
  budget: PreviewBudget = { limit: AI_SETTINGS.MAX_PREVIEWS, used: 0 }, policy: SearchPolicy = SEARCH_POLICY.BEAM, visit?: Visit): BattleAction | undefined {
  if (state.result) return
  if (state.phase === BATTLE_PHASE.MULLIGAN) return state.players[owner].mulliganDone ? undefined : chooseMulligan(state.players[owner])
  if (decisionOwner(state) !== owner) return

  const own = state.players[owner]
  const holding = new Set(own.board.flatMap(unit => unit && holdsPosition(unit) ? [unit.instanceId] : []))
  const root = selectableGroups(state, owner)
  const endTurn = root.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
  const fallback = endTurn ?? (root[0] && actionAt(root[0], 0n))

  if (!holding.size && root.length === 1 && actionGroupSize(root[0]) === 1n) return fallback

  const { view } = planningPosition(state, owner)
  const profile = strategyFor(own.strategyId ?? own.deckId)

  if (holding.size) {
    const attacks = [...battleActionGroups(state, owner, action => action.type === BATTLE_ACTION.ATTACK)].flatMap(group => group.actions)
    const win = winningHeroAttack(view, owner, attacks, holding, budget)

    if (win) return win
  }

  const groupFollowups = policy === SEARCH_POLICY.FOLLOWUPS
  let frontier: Branch[] = [{ state: view, depth: 0, score: evaluatePosition(view, owner, profile, weights) }]
  let finished: Branch | undefined
  let partial: Branch | undefined

  while (frontier.length && budget.used < budget.limit) {
    const branches: Branch[] = []
    const available = budget.limit - budget.used

    let spentThisLayer = 0
    for (const [index, branch] of frontier.entries()) {
      if (budget.used >= budget.limit) break

      const position = branch.state
      const pending = Boolean(position.pendingChoice || position.pendingSummon)
      const nextDepth = branch.depth + (groupFollowups && pending ? 0 : 1)
      const remainingDepths = BEAM_SETTINGS.DEPTH + 1 - branch.depth
      const share = policy === SEARCH_POLICY.SAMPLING
        ? (available / remainingDepths - spentThisLayer) / (frontier.length - index)
        : available / (remainingDepths * frontier.length)
      const allowance = Math.max(1, Math.floor(share))
      const groups = selectableGroups(position, owner)
      const stop = groups.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
      const moves = groups.filter(group => group.actions[0].type !== BATTLE_ACTION.END_TURN)
      const candidates = stop ? [stop] : []

      if (nextDepth <= BEAM_SETTINGS.DEPTH || !stop) {
        const count = allowance - candidates.length
        const sampled = policy === SEARCH_POLICY.SAMPLING ? sampleCandidates(position, owner, moves, count)
          : shortlist(moves, allowance).slice(0, count)

        candidates.push(...sampled)
      }

      const before = budget.used

      for (const { action, next } of searchPreviews(position, owner, candidates, groups, budget)) {
        if (!branch.first && !root.some(group => actionIndex(group, action) !== undefined)) continue

        const first = branch.first ?? action
        const endTurnAction = action.type === BATTLE_ACTION.END_TURN
        const depth = groupFollowups && endTurnAction ? branch.depth : nextDepth
        const child = { state: next, first, depth, score: evaluatePosition(next, owner, profile, weights) }
        const changedOwner = decisionOwner(next) !== owner
        const pendingResponse = groupFollowups && changedOwner && next.turn === state.turn && !next.result
        const ending = endTurnAction && !(groupFollowups && (next.pendingChoice || next.pendingSummon))
        const complete = next.result || ending || next.turn !== state.turn || changedOwner
        const leaf = pendingResponse ? LEAF.INTERRUPTED : complete ? LEAF.COMPLETE : LEAF.OPEN

        visit?.(first, action, depth, leaf, child.score)
        if (next.result?.winner === owner) return first
        if (leaf === LEAF.INTERRUPTED) {
          // A response belonging to the other player is an unresolved leaf, not a completed turn.
          if (!partial || child.score > partial.score) partial = child
        } else if (leaf === LEAF.COMPLETE) {
          if (!finished || child.score > finished.score) finished = child
        } else {
          if (depth <= BEAM_SETTINGS.DEPTH) branches.push(child)
          if (!partial || child.score > partial.score) partial = child
        }
      }
      spentThisLayer += budget.used - before
    }
    frontier = nextFrontier(branches)
  }

  return finished?.first ?? partial?.first ?? fallback
}
