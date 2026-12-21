import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { definitionIndex, definitionTable } from '../../scripts/ai-training/policy/definitions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { POLICY_COLUMNS } from '../../scripts/ai-training/policy/features.ts'
import { immediateLosses } from '../../scripts/ai-training/policy/immediateLoss.ts'
import { stateDictionary } from '../../scripts/ai-training/policy/observation.ts'
import { BOARD_REFERENCE, SPATIAL_EDGE_TYPES, spatialEdges } from '../../scripts/ai-training/policy/spatial.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const catalog = definitionIndex(definitionTable(officialCards, officialHeroes))

function spatial(state, owner = 0) {
  const dictionary = stateDictionary(undefined, true)
  const { candidates } = policyActions(state, owner)
  const input = entityInputs(state, owner, candidates, ATTACK_COLUMNS, true, catalog, dictionary)

  return { ...input, candidates, columns: dictionary.columns }
}

test('relative lanes cover empty slots, align both seats and omit absolute action indices', () => {
  const state = scenario('emp-guard')
  const { rows, entities, candidates } = spatial(state)
  const slots = candidates.flatMap(({ action }, i) => action.slot === undefined ? [] : [i])
  assert.equal(slots.length, 6)
  for (const i of slots) {
    assert.equal(rows[i * POLICY_COLUMNS.length + POLICY_COLUMNS.indexOf('position')], 0)
    assert.equal(entities.refs[i][1], entities.lanes[candidates[i].action.slot])
  }
  for (const lane of entities.lanes) {
    assert.equal(entities.tokens[lane][ATTACK_COLUMNS.indexOf('position')], 0)
    assert.equal(entities.tokens[lane][ATTACK_COLUMNS.indexOf('empty')], 1)
  }
  state.active = 1
  const mirrored = spatial(state, 1).entities
  for (const [i, token] of mirrored.lanes.entries()) {
    assert.equal(token, mirrored.zones[Math.floor(i / 6)][6 - i % 6])
  }
  const edges = spatialEdges([], entities.lanes)
  assert.equal(edges.length, 144)
  assert.equal(new Set(edges.map(row => row[2])).size, 44)
  assert.deepEqual(edges.map(row => row[2]), spatialEdges([], mirrored.lanes).map(row => row[2]))
  assert.equal(edges[6][2], edges[5 * 12 + 11][2])
  assert.notEqual(edges[1][2], edges[12][2])
})

test('source and return slot references keep their endpoints without an address feature', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 0, 'emp-guard')
  const target = addUnit(state, 0, 'emp-recruit')
  unit.attackProtectorId = target.instanceId
  state.players[0].exile.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++, lastSlot: 4 })
  const { entities, columns } = spatial(state)
  assert(!columns.some(key => /\.board\.\d|\/lastSlot$/.test(key)))
  const has = (a, b, kind) => entities.edges.some(([from, to, id]) =>
    from === a && to === b && SPATIAL_EDGE_TYPES[id] === kind)
  assert(has(entities.lanes[0], entities.lanes[1], BOARD_REFERENCE.SOURCE))
  assert(has(entities.zones[4][0], entities.lanes[4], BOARD_REFERENCE.LAST))
  unit.occupiesWholeBoard = true
  state.players[0].board[1] = null
  const board = spatial(state).entities
  for (const slot of board.lanes.slice(0, 6)) {
    assert.equal(board.tokens[slot][ATTACK_COLUMNS.indexOf('empty')], 0)
  }
  assert.equal(board.edges.filter(e => SPATIAL_EDGE_TYPES[e[2]] === BOARD_REFERENCE.OCCUPANT).length, 5)
})

test('immediate defeat requires lethal self-damage or fatigue and a resolved action', () => {
  for (const [id, health] of [['bloodline-herald', 4], ['tower-research-note', 1]]) {
    const state = scenario(id)
    const player = state.players[0]
    player.deck = []
    player.health = health
    const { candidates } = policyActions(state, 0)
    const plays = candidates.flatMap(({ action }, i) => action.instanceId === player.hand[0].instanceId ? [i] : [])
    assert(plays.length)
    const before = structuredClone(state)
    const labels = immediateLosses(state, 0, candidates)
    assert.deepEqual(labels.defeated, plays)
    assert(labels.alternatives.length)
    assert.deepEqual(state, before)
    player.health = 30
    assert.deepEqual(immediateLosses(state, 0, candidates).defeated, [])
    player.health = health
    addUnit(state, 1, 'emp-guard').concealedCost = 1
    assert.deepEqual(immediateLosses(state, 0, candidates).defeated, [])
  }
})
