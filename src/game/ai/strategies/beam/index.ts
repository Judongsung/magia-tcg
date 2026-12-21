import { AI_SETTINGS, BEAM_SETTINGS, type EvaluationWeights } from '../../../../constants/battle/ai.ts'
import { BATTLE_EVENT } from '../../../../constants/battle/events.ts'
import { BATTLE_ACTION, BATTLE_FIELD, BATTLE_PHASE, BATTLE_RULES } from '../../../../constants/battle/rules.ts'
import { actionAt, actionGroupSize, actionIndex, battleActionGroups } from '../../../battle/actions.ts'
import { battleCards } from '../../../battle/cards/cardCatalog.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../battle/types.ts'
import { hasActiveTaunt } from '../../../battle/board/concealment.ts'
import { opponent } from '../../../battle/players.ts'
import { createPositionScorer } from '../../evaluate.ts'
import { chooseMulligan } from '../../mulligan.ts'
import { planningPosition } from '../../planning.ts'
import { decisionOwner, searchPreviews, winningHeroAttack, type PreviewBudget } from '../../search.ts'
import { strategyFor } from '../../strategy.ts'
import { BASIC_BEAM, type BeamPolicy } from './config.ts'
import { LEAF, type Leaf } from './followups.ts'
import { resolveOpponentChoices } from './opponentChoices.ts'
import { winningAttackThroughTaunt } from '../../tauntLethal.ts'

type Visit = (first: BattleAction, action: BattleAction, depth: number, leaf: Leaf, score: number, before: BattleState, next: BattleState) => void

export interface BeamStudyMetrics {
  candidatesEvaluated: number
  candidatesClipped: number
  tauntSkipped: number
}

interface Branch {
  depth: number
  state: BattleState
  first?: BattleAction
  score: number
  sampledReply?: boolean
}

function selectableGroups(state: BattleState, owner: PlayerIndex) {
  return [...battleActionGroups(state, owner, action => action.type !== BATTLE_ACTION.SURRENDER)].filter(group => actionGroupSize(group))
}

// Planning starts with empty history. Only count draws on this line, leaving room for the next turn's draw.
function safeDraws(state: BattleState, owner: PlayerIndex, initialFatigue: number) {
  const player = state.players[owner]
  if (state.result || state.active === owner || player.fatigue > initialFatigue ||
    player.deck.length < BATTLE_RULES.DRAWS_PER_TURN ||
    player.hand.length + BATTLE_RULES.DRAWS_PER_TURN > BATTLE_RULES.HAND_LIMIT) return 0

  let count = 0
  for (const event of state.history) {
    if (event.owner !== owner) continue
    if (event.kind === BATTLE_EVENT.BURN) return 0
    if (event.kind === BATTLE_EVENT.DRAW) count++
  }

  return count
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

export function createBeamStrategy(policy: BeamPolicy) {
  return (state: BattleState, owner: PlayerIndex, weights?: EvaluationWeights, budget?: PreviewBudget) =>
    searchBeam(policy, state, owner, weights, budget)
}

export function chooseBeamAction(state: BattleState, owner: PlayerIndex, weights?: EvaluationWeights,
  budget?: PreviewBudget, policy: BeamPolicy = BASIC_BEAM, visit?: Visit, metrics?: BeamStudyMetrics) {
  return searchBeam(policy, state, owner, weights, budget, visit, metrics)
}

function searchBeam(policy: BeamPolicy, state: BattleState, owner: PlayerIndex, weights: EvaluationWeights = AI_SETTINGS,
  budget: PreviewBudget = { limit: AI_SETTINGS.MAX_PREVIEWS, used: 0 }, visit?: Visit, metrics?: BeamStudyMetrics): BattleAction | undefined {
  if (state.result) return
  if (state.phase === BATTLE_PHASE.MULLIGAN) return state.players[owner].mulliganDone ? undefined : chooseMulligan(state.players[owner], battleCards(state))
  if (decisionOwner(state) !== owner) return

  const own = state.players[owner]
  const root = selectableGroups(state, owner)
  const endTurn = root.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
  const fallback = endTurn ?? (root[0] && actionAt(root[0], 0n))

  if (root.length === 1 && actionGroupSize(root[0]) === 1n) return fallback

  const { view } = planningPosition(state, owner)
  const attacks = root.filter(group => group.actions[0].type === BATTLE_ACTION.ATTACK).flatMap(group => group.actions)
  const win = winningHeroAttack(view, owner, attacks, budget, AI_SETTINGS.ORDINARY_PLAY_MIN_PREVIEWS)

  if (win) return win

  const profile = strategyFor(own.strategyId ?? own.deckId)
  const { followups, sampler } = policy
  const unlock = policy.unlock?.(view, owner)
  const evaluate = (policy.createScorer ?? createPositionScorer)(view, owner, profile, weights)
  const score = (next: BattleState) => evaluate(next) + (unlock && !next.result ? unlock(next) : 0)
  const compareFinished = (a: Branch, b: Branch) => b.score - a.score ||
    safeDraws(b.state, owner, own.fatigue) - safeDraws(a.state, owner, own.fatigue)
  const finalists: Branch[] = []
  const reserve = policy.reply
    ? Math.min(BEAM_SETTINGS.REPLY_PREVIEWS, Math.floor((budget.limit - budget.used) * BEAM_SETTINGS.REPLY_BUDGET_SHARE)) : 0
  const canProbeTaunt = Boolean(policy.tauntFinish && attacks.length && (policy.tauntReserve || metrics)
    && view.players[opponent(owner)].board.some(unit => unit && hasActiveTaunt(unit)
      && attacks.some(action => action.type === BATTLE_ACTION.ATTACK && action.target === unit.instanceId)))
  const tauntReserve = canProbeTaunt ? Math.min(policy.tauntReserve ?? 0, Math.max(0, budget.limit - budget.used - reserve - 1)) : 0
  const ownBudget = reserve || tauntReserve ? { limit: budget.limit - reserve - tauntReserve, used: budget.used } : budget
  let frontier: Branch[] = [{ state: view, depth: 0, score: evaluate(view) }]
  let finished: Branch | undefined
  let partial: Branch | undefined

  while (frontier.length && ownBudget.used < ownBudget.limit) {
    const branches: Branch[] = []
    const available = ownBudget.limit - ownBudget.used

    let spentThisLayer = 0
    for (const [index, branch] of frontier.entries()) {
      if (ownBudget.used >= ownBudget.limit) break

      const position = branch.state
      const nextDepth = branch.depth + followups.cost(position)
      const remainingDepths = BEAM_SETTINGS.DEPTH + 1 - branch.depth
      const share = sampler.share(available / remainingDepths, frontier.length, index, spentThisLayer)
      const allowance = Math.max(1, Math.floor(share))
      const groups = selectableGroups(position, owner)
      const stop = groups.find(group => group.actions[0].type === BATTLE_ACTION.END_TURN)?.actions[0]
      const moves = groups.filter(group => group.actions[0].type !== BATTLE_ACTION.END_TURN)
      const candidates = stop ? [stop] : []

      if (nextDepth <= BEAM_SETTINGS.DEPTH || !stop) {
        const count = allowance - candidates.length

        candidates.push(...sampler.select(position, owner, moves, count, allowance))
      }

      const before = ownBudget.used

      let evaluated = 0
      for (const { action, next } of searchPreviews(position, owner, candidates, groups, ownBudget, policy.preserveCandidateOrder)) {
        evaluated++
        if (metrics) metrics.candidatesEvaluated++
        budget.used = ownBudget.used
        if (!branch.first && !root.some(group => actionIndex(group, action) !== undefined)) continue

        const first = branch.first ?? action
        const depth = branch.depth + followups.cost(position, action)
        const child: Branch = { state: next, first, depth, score: score(next), sampledReply: branch.sampledReply }
        let leaf = followups.leaf(next, action, state.turn, owner)

        visit?.(first, action, depth, leaf, child.score, position, next)
        if (!branch.sampledReply && next.result?.winner === owner) return first
        if (leaf === LEAF.INTERRUPTED) {
          const remaining = ownBudget.limit - ownBudget.used
          const replies = { limit: Math.ceil(remaining * BEAM_SETTINGS.FORCED_REPLY_BUDGET_SHARE), used: 0 }
          const resolved = resolveOpponentChoices(next, owner, state.turn, replies, score)

          ownBudget.used += replies.used
          budget.used = ownBudget.used
          if (!branch.sampledReply && resolved.forcedWin) return first
          if (!resolved.state) {
            if (!partial || child.score > partial.score) partial = child
            continue
          }

          // Resume from the least favorable observed response. A win on that one line is an estimate.
          child.sampledReply = true
          child.state = resolved.state
          child.score = score(resolved.state)
          leaf = resolved.state.result || resolved.state.turn !== state.turn || decisionOwner(resolved.state) !== owner
            ? LEAF.COMPLETE : LEAF.OPEN
        }
        if (leaf === LEAF.COMPLETE) {
          if (!finished || compareFinished(child, finished) < 0) finished = child
          if (reserve) {
            const previous = finalists.findIndex(branch => branch.first === first)

            if (previous < 0 || compareFinished(child, finalists[previous]) < 0) {
              if (previous >= 0) finalists.splice(previous, 1)
              finalists.push(child)
              finalists.sort(compareFinished)
              finalists.splice(BEAM_SETTINGS.REPLY_FINALISTS)
            }
          }
        } else {
          if (depth <= BEAM_SETTINGS.DEPTH) branches.push(child)
          if (!partial || child.score > partial.score) partial = child
        }
      }
      if (metrics && ownBudget.used >= ownBudget.limit) metrics.candidatesClipped += candidates.length - evaluated
      spentThisLayer += ownBudget.used - before
    }
    frontier = nextFrontier(branches)
  }

  if (policy.reply && finalists.length > 1) {
    const allowance = Math.floor(reserve / finalists.length)

    for (const branch of finalists) branch.score += policy.reply(branch.state, owner, budget, allowance, profile, weights)
    finalists.sort(compareFinished)

    return finalists[0].first
  }

  if (metrics && canProbeTaunt && budget.used >= budget.limit) metrics.tauntSkipped++
  if (policy.tauntFinish && attacks.length && budget.used < budget.limit) {
    const limit = Math.min(AI_SETTINGS.TAUNT_CLEAR_MAX_PREVIEWS, budget.limit - budget.used)
    const probe = { used: 0, limit }
    const winningTrade = winningAttackThroughTaunt(view, owner, attacks, probe)

    budget.used += probe.used
    if (winningTrade) return winningTrade
  }

  return finished?.first ?? partial?.first ?? fallback
}
