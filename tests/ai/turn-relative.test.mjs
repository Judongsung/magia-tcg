import test from 'node:test'
import assert from 'node:assert/strict'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { rootIndices, positionKey, turnWorld, uniquePaths } from '../../scripts/ai-training/reinforcement/turns/branches.ts'
import { advance } from '../../scripts/ai-training/reinforcement/turns/simulate.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'

test('turn candidates keep pass, different sources, then additional placements', () => {
  const moves = [
    { type: 'summon', instanceId: 4, slot: 1 },
    { type: 'summon', instanceId: 4, slot: 0 },
    { type: 'cast', instanceId: 5 },
    { type: 'end-turn' },
    { type: 'attack', attackerId: 7, target: 'hero' },
  ].map(action => ({ action }))
  const scores = [8, 10, 5, -10, 1]
  assert.deepEqual(rootIndices(moves, scores), [3, 1, 2, 4])
  assert.deepEqual(rootIndices(moves.slice(0, 4), scores), [3, 1, 2, 0])
})

test('merge only when every paired end state matches, including turn RNG', () => {
  const state = scenario('association-recommendation')
  const key = positionKey(state)
  assert.equal(key, positionKey({ ...state, history: [] }))
  const next = positionKey({ ...state, randomState: state.randomState + 1 })
  const paths = [{ ends: [key, next] }, { ends: [key, next] }, { ends: [key, key] }]
  assert.deepEqual(uniquePaths(paths), [paths[0], paths[2]])
})

test('paired worlds preserve known cards, triggered draws, observations and root choices', () => {
  const state = scenario('association-recommendation')
  state.active = 0
  const other = state.players[1]
  const card = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
  other.hand = [card('cult-fanatic'), card('emp-guard'), card('emp-recruit'), { ...card('emp-recruit'), costAdjustment: -1 }]
  other.deck = [card('emp-guard'), card('emp-guard'), card('emp-guard')]
  const eligible = [...other.hand, ...other.deck].filter(c => c !== other.hand[1])
  const entry = { state, step: 1, exchangeable: eligible.map(c => c.instanceId) }
  const initial = structuredClone(state)
  const worlds = Array.from({ length: 8 }, (_, i) => turnWorld(entry, i))
  assert.deepEqual(worlds[0], turnWorld(entry, 0))
  assert.deepEqual(state, initial)
  assert(worlds.some(s => s.players[1].hand[2].cardId === 'emp-guard'))
  for (const w of worlds) {
    for (const i of [0, 1, 3]) assert.deepEqual(w.players[1].hand[i], other.hand[i])
    assert.deepEqual(planningPosition(w, 0).view, planningPosition(state, 0).view)
    assert.deepEqual(policyActions(w, 0).candidates, policyActions(state, 0).candidates)
  }
  state.players[0].opponentHandRevealed = true
  assert.deepEqual(turnWorld(entry, 1).players[1].hand, other.hand)
})

test('a turn ends at the next turn boundary or immediately on lethal fatigue', async () => {
  const state = scenario('association-recommendation')
  state.active = 0
  const never = async () => assert.fail('crossed a turn boundary')
  const passed = await advance(state, never, { type: 'end-turn' })
  assert.equal(passed.moves.length, 1)
  assert.equal(passed.state.active, 1)
  const player = state.players[0]
  player.deck = []
  player.health = 1
  const lost = await advance(state, never, { type: 'cast', instanceId: player.hand[0].instanceId })
  assert.equal(lost.state.result.winner, 1)
  assert.equal(lost.moves.length, 1)
})

test('an opponent death choice resolves on its own seat before the active turn continues', async () => {
  const state = scenario('emp-recruit')
  state.active = 0
  state.deferOpponentChoices = true
  const attacker = addUnit(state, 0, 'emp-recruit')
  const defender = addUnit(state, 1, 'seria-cocoon-sentinel')
  defender.health = attacker.attack
  const root = { type: 'attack', attackerId: attacker.instanceId, target: defender.instanceId }
  const result = await advance(state, async (s, owner) => {
    if (owner === 1) {
      assert.equal(s.pendingSummon.controller, 1)
      return policyActions(s, owner).candidates[0].action
    }
    return { type: 'end-turn' }
  }, root)
  assert.equal(result.moves[1].owner, 1)
  assert.equal(result.moves.at(-1).owner, 0)
  assert.equal(result.state.turn, state.turn + 1)
})
