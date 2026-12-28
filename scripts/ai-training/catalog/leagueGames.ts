import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { BATTLE_PHASE, PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import { replayMatch, type ActionRecord } from '../../ai-simulation/matches/match.ts'
import { groupIndices, policyActions } from '../policy/actions.ts'
import type { Game } from '../reinforcement/league/play.ts'
import type { Plan } from '../reinforcement/league/schedule.ts'
import { sources } from '../reinforcement/preference/selection.ts'
import { insert } from './database.ts'
import { automaticWriter } from './automatic.ts'
import { decisionWriter } from './decisions.ts'
import { fixtureWriter } from './selfplay.ts'

const MASS_TOLERANCE = 1e-8

// The archive does not require the original models to be installed. Only offers
// include behavior probabilities. A teacher score is never a substitute for one.
function distribution(p: number[], selected: number) {
  assert.ok(p.every(x => Number.isFinite(x) && x >= 0 && x <= 1) && p[selected] > 0)
  assert.ok(Math.abs(p.reduce((s, x) => s + x, 0) - 1) < MASS_TOLERANCE)
  const entropy = p.reduce((s, x) => x ? s - x * Math.log(x) : s, 0)

  return { greedy: p.indexOf(Math.max(...p)), entropy }
}

function legalMoves(state: BattleState, { action, owner }: ActionRecord) {
  // Beam can play a different copy or a combination outside the neural sample.
  // Retain that exact recorded choice. Do not substitute the model's best move.
  const result = policyActions(state, owner, action, true)
  const { candidates, selected } = result
  assert.ok(candidates[selected], 'Missing recorded action')
  assert.deepEqual(JSON.parse(JSON.stringify(candidates[selected].action)), action)

  return result
}

export function writeLeagueGames(db: DatabaseSync, dataset: number, plan: Plan, games: Game[],
  player: (alias: string) => number) {
  const fixtureAt = fixtureWriter(db, dataset, plan.roster)
  const addGame = insert(db, 'INSERT INTO matches(fixture_id,starter,winner,reason,turns,state_hash) VALUES (?,?,?,?,?,?)')
  const addStep = automaticWriter(db)
  const decisions = decisionWriter(db)
  const fixtureIds = new Map<number, number>()
  const order = sources(plan.fixtures)
  assert.equal(order.length, plan.fixtures.length)
  assert.equal(games.length, order.length * PLAYER_INDICES.length)
  let count = 0

  for (const spec of order) {
    const pair = Math.floor((spec.matchId - 1) / PLAYER_INDICES.length)
    const fixture = plan.fixtures[pair]
    const { a, b, seats, seed } = fixture
    assert.equal(seats.length, PLAYER_INDICES.length)
    const id = fixtureAt(pair, spec, [player(seats[0]), player(seats[1])])
    fixtureIds.set(seed, id)
    const decks = [plan.roster[a], plan.roster[b]] as const
    for (const start of PLAYER_INDICES) {
      const matchId = pair * PLAYER_INDICES.length + start + 1
      const { match, actions, offers } = games[matchId - 1]
      assert.ok(match.matchId === matchId && match.seed === seed && match.startingPlayer === start)
      assert.deepEqual(match.deckIds, decks.map(d => d.id))
      assert.equal(match.trial?.variant, seats.join('/'), 'Match seats differ from the schedule')
      assert.ok(match.result && !match.error && match.stateHash)
      const game = addGame(id, start, match.result.winner, match.result.reason, match.turns, match.stateHash)
      const write = decisions(game)
      const pending = new Map(offers.map(o => [o.step, o]))
      assert.equal(pending.size, offers.length)
      try {
        replayMatch([...decks], match, actions, false, (state, entry) => {
          const { owner, step, turn } = entry
          const moves = state.phase === BATTLE_PHASE.MULLIGAN ? null : legalMoves(state, entry)
          if (!moves || moves.candidates.length === 1) {
            addStep(game, entry)
            return
          }
          const { candidates, selected, sampled } = moves
          const offer = pending.get(step)
          if (offer) {
            assert.ok(offer.seed === seed && offer.matchId === matchId && offer.original === selected && !sampled)
            assert.ok(offer.alternative !== selected && candidates[offer.alternative] && owner === state.active)
            player(offer.proposer)
            pending.delete(step)
          }
          const row = { owner, step, turn, outOfTurn: state.active !== owner, sampled, selected,
            groups: groupIndices(candidates), ...offer && distribution(offer.probabilities, selected) }
          write(state, row, candidates, offer?.probabilities)
          count++
        })
        assert.ok(!pending.size, 'Offer without a decision')
      } catch (cause) {
        throw new Error('League replay failed at match ' + matchId + ', seed ' + seed, { cause })
      }
    }
  }

  return { fixtureIds, decisions: count }
}
