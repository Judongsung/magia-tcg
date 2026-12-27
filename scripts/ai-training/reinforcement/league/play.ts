import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { BATTLE_PHASE } from '../../../../src/constants/battle/rules.ts'
import { randomIndex } from '../../../../src/game/battle/random.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { matchSteps, replayMatch } from '../../../ai-simulation/matches/match.ts'
import { policyActions, type Candidate } from '../../policy/actions.ts'
import { deriveSeed } from '../../policy/seeds.ts'
import { decisionRandom, type Random } from '../../selfplay/turn.ts'
import { START } from '../preference/balance/strata.ts'
import { turnStage } from '../preference/dataset/classify.ts'
import { distinguishable } from '../preference/selection.ts'
import { sampleAction, trainedEntities } from '../sampling.ts'
import type { Player, Pool, Seats } from './pool.ts'
import { CELLS, family, type Offer, type Plan } from './schedule.ts'

const MIN_PROBABILITY = 0.01
const PROPOSAL_STREAM = 2
const REPEAT_STREAM = 3
const PRIORITY_STREAM = 4
const PHASE = 'mixed-policy'

function weighted<T extends { weight: number }>(items: T[], rng: Random) {
  let draw = randomIndex(rng, items.reduce((s, item) => s + item.weight, 0))
  for (const item of items) {
    draw -= item.weight
    if (draw < 0) return item
  }

  throw new Error('No available policy')
}

// Draw once per paired trial. Neither the winner nor the branch index enters this schedule.
export function followSeats(players: Pool['entries'], seats: Seats, seed: number, step: number, rounds: number) {
  const rng = { randomState: deriveSeed(seed, step, REPEAT_STREAM) || REPEAT_STREAM }
  const all = players.flatMap(a => players.map(b => ({ seats: [a.id, b.id] as Seats, weight: a.weight * b.weight })))
  let remaining = all.filter(x => !isDeepStrictEqual(x.seats, seats))
  const result = [seats]
  for (let i = 0; i < rounds; i++) {
    if (!remaining.length) remaining = all
    const selected = weighted(remaining, rng)
    result.push(selected.seats)
    remaining = remaining.filter(x => x !== selected)
  }

  return result
}

function scores(player: Player, state: BattleState, owner: PlayerIndex, moves: Candidate[], unknown: Set<string>) {
  assert.ok(player.score && player.model)
  const result = player.score(state, owner, moves)
  const width = player.model.context?.entities?.observation?.columns.length
  assert.ok(width && result.entities)
  if (result.entities.untrainedColumns?.length) trainedEntities(result.entities, width, unknown)

  return result.scores
}

export function choose(pool: Pool, id: string, state: BattleState, owner: PlayerIndex, rng: Random,
  unknown: Set<string>, inspect = false) {
  const p = pool.get(id)
  if (state.phase === BATTLE_PHASE.MULLIGAN || (!inspect && !p.score)) return { action: p.choose(state, owner) }
  const { candidates, sampled } = policyActions(state, owner)
  if (candidates.length === 1 && p.score) return { action: candidates[0].action }
  if (!p.score) {
    const action = p.choose(state, owner)
    const selected = candidates.findIndex(x => isDeepStrictEqual(x.action, action))
    const probabilities = candidates.map((_, i) => Number(i === selected))

    return { action, candidates, sampled, selected, probabilities }
  }
  const draw = sampleAction(scores(p, state, owner, candidates, unknown), pool.temperature, rng)

  return { action: candidates[draw.selected].action, candidates, sampled, selected: draw.selected, probabilities: draw.probabilities }
}

function propose(pool: Pool, source: string, state: BattleState, owner: PlayerIndex, candidates: Candidate[],
  original: number, seed: number, cell: string, unknown: Set<string>) {
  const other = pool.entries.filter(p => p.id !== source)
  // Keep the proposer fixed even when its first move agrees with the recorded action.
  const rng = { randomState: deriveSeed(seed, CELLS.indexOf(cell), PROPOSAL_STREAM) || PROPOSAL_STREAM }
  const proposer = other.length ? weighted(other, rng).id : source
  const p = pool.get(proposer)
  let order: number[]
  if (p.score) {
    const logits = scores(p, state, owner, candidates, unknown)
    const { probabilities } = sampleAction(logits, pool.temperature, rng)
    order = probabilities.map((_, i) => i).filter(i => i !== original && probabilities[i] >= MIN_PROBABILITY)
      .sort((a, b) => logits[b] - logits[a])
  } else {
    const action = p.choose(state, owner)
    order = candidates.flatMap((x, i) => i !== original && isDeepStrictEqual(x.action, action) ? [i] : [])
  }
  if (!order.length) return
  const { arms, entities } = pool.teacher.extract(state, owner, candidates)
  if (entities?.untrainedColumns?.length) trainedEntities(entities, pool.teacher.width, unknown)
  const alternative = distinguishable(arms, original, order)

  if (alternative !== undefined) return { proposer, alternative }
}

export function play(pool: Pool, plan: Plan, matchId: number, collect: boolean) {
  const { seed, a, b, seats } = plan.fixtures[Math.floor((matchId - 1) / 2)]
  const decks = [plan.roster[a], plan.roster[b]] as const
  const startingPlayer = ((matchId - 1) % 2) as PlayerIndex
  const rng = decisionRandom(seed, startingPlayer)
  const trial = { phase: PHASE, variant: seats.join('/'), owner: startingPlayer, weights: {} }
  const steps = matchSteps([...decks], { matchId, seed, deckIds: [decks[0].id, decks[1].id], startingPlayer, trial })
  const offers = new Map<string, Offer>()
  const priorities = new Map<string, number>()
  const unknown = new Set<string>()
  let turn = steps.next()
  while (!turn.done) {
    const { state, owner, step } = turn.value
    const source = seats[owner]
    const start = owner === startingPlayer ? START.FIRST : START.SECOND
    const cell = [family(decks[owner]), turnStage(state.turn), start].join('/')
    // Uniform random priority among successful offers. Skip proposal work if it cannot win.
    const priority = collect ? deriveSeed(seed, step, PRIORITY_STREAM) : Infinity
    const inspect = state.active === owner && priority < (priorities.get(cell) ?? Infinity)
    const { action, candidates, sampled, selected, probabilities } = choose(pool, source, state, owner, rng, unknown, inspect)
    assert.ok(action, 'Missing action at match ' + matchId + ' step ' + step)
    if (inspect && candidates && candidates.length > 1 && !sampled && selected >= 0 && probabilities[selected] >= MIN_PROBABILITY) {
      const proposal = propose(pool, source, state, owner, candidates, selected, seed, cell, unknown)
      if (proposal) {
        priorities.set(cell, priority)
        offers.set(cell, { seed, matchId, step, cell, original: selected,
          randomState: rng.randomState, probabilities, ...proposal })
      }
    }
    turn = steps.next(action)
  }
  const { match, actions } = turn.value
  assert.ok(match.result && !match.error, match.error)
  replayMatch([...decks], match, actions)

  return { match, actions, offers: [...offers.values()], unknown: [...unknown] }
}

export type Game = ReturnType<typeof play>
