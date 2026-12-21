import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { definitionIndex, definitionTable, PolicyDefinitionMismatch } from '../../scripts/ai-training/policy/definitions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { DEFINITION_EDGE_TYPES } from '../../scripts/ai-training/policy/relations.ts'
import { compileEntities } from '../../scripts/ai-training/policy/attention.ts'

const table = definitionTable(officialCards, officialHeroes)
const catalog = definitionIndex(table)

function features(schema, index) {
  return new Map(schema.records[index - 1].features.map(([i, v]) => [schema.columns[i], v]))
}

test('all official gameplay leaves and ordered arrays reach sparse model inputs', () => {
  assert.equal(table.records.length, officialCards.length + officialHeroes.length)
  const { columns } = table
  assert.equal(new Set(columns).size, columns.length)
  for (const [i, { kind, id, features: values }] of table.records.entries()) {
    const original = (kind === 'card' ? officialCards : officialHeroes).find(c => c.id === id)
    const encoded = features(table, i + 1)
    assert.equal(encoded.size, values.length)
    function check(value, path) {
      if (Array.isArray(value)) {
        assert.equal(encoded.get(JSON.stringify(['array', path, value.length])), 1)
        value.forEach((v, j) => check(v, [...path, j]))
      } else if (value && typeof value === 'object') {
        for (const [key, v] of Object.entries(value)) {
          if (key === 'textKey' || (path.length === 1 && ['id', 'artUrl', 'artCrop', 'portraitUrl', 'portraitCrop'].includes(key))) continue
          check(v, [...path, key])
        }
      } else if (typeof value === 'number') {
        assert.equal(encoded.get(JSON.stringify(['number', path])), 1)
        assert.equal(encoded.get(JSON.stringify(['value', path])), Math.sign(value) * Math.log1p(Math.abs(value)))
      } else {
        assert.equal(encoded.get(JSON.stringify(['value', path, value])), 1)
      }
    }
    check(original, [kind])
  }
})

test('new nested mechanics, ordered options, cycles and linked templates need no feature list edits', () => {
  const a = { id: 'a', nextRule: { branch: [{ flag: false, n: 0 }, null, [], {}], nested: { payload: 'b' } } }
  const b = { id: 'b', effects: [{ type: 'new', cardId: 'a', amount: 4 }] }
  const hero = { id: 'h', power: { passive: { effects: [{ cardId: 'a' }] } } }
  const run = () => {
    const schema = definitionTable([a, b], [hero])
    return features(schema, definitionIndex(schema).hero(hero))
  }
  const first = run()
  const frozen = definitionIndex(definitionTable([a, b], [hero]))
  b.effects[0].amount = 5
  assert.notDeepEqual(first, run())
  assert.throws(() => frozen.checkCards(new Map([['a', a], ['b', b]])),
    error => error instanceof PolicyDefinitionMismatch && /Rebuild/.test(error.message))
  assert.throws(() => frozen.hero({ ...hero, id: 'local-hero' }), PolicyDefinitionMismatch)
  assert.throws(() => frozen.card({ ...a, id: 'local-card' }), PolicyDefinitionMismatch)
  const second = run()
  a.nextRule.branch.reverse()
  assert.notDeepEqual(second, run())
  assert.throws(() => definitionTable([{ id: 'a', cardId: 'missing' }], []), /Unresolved/)
  assert.throws(() => definitionTable([{ id: 'a', unknown: NaN }], []), /Unsupported/)
  assert.throws(() => catalog.card({ ...officialCards[0], newMechanic: true }), /Rebuild/)
})

test('both hero powers retain zero, false, null and absent fields as distinct inputs', () => {
  const inputs = [0, false, null, undefined].map(value => {
    const heroes = ['player', 'opponent'].map(id => ({
      id, power: { cost: 1, effects: [], passive: value === undefined ? {} : { futureRule: value } },
    }))
    const schema = definitionTable([], heroes)
    return heroes.map(hero => features(schema, definitionIndex(schema).hero(hero)))
  })
  for (const [i, row] of inputs.entries()) {
    for (const other of inputs.slice(i + 1)) {
      for (const side of [0, 1]) assert.notDeepEqual(row[side], other[side])
    }
  }
})

function encode(state) {
  const { candidates } = policyActions(state, 0)
  return entityInputs(state, 0, candidates, ATTACK_COLUMNS, true, catalog).entities
}

test('bind heroes, gear, projects, grave and exile while masking unknown enemies', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 0, 'emp-guard')
  const enemy = addUnit(state, 1, 'emp-recruit')
  enemy.concealedCost = 1
  const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
  unit.equipment = [entry(officialCards.find(c => c.equip).id)]
  state.players[0].project = { ...entry(officialCards.find(c => c.project).id), progress: 0, completed: false, baseline: 0 }
  state.players[0].graveyard = [entry('emp-nagne')]
  state.players[1].exile = [entry('emp-recruit')]
  const before = encode(state)
  const def = i => table.records[before.definitions[i] - 1]
  for (const side of [0, 1]) assert.equal(def(before.zones[side][0]).id, state.players[side].heroId)
  assert.equal(def(before.zones[2][0]).id, 'emp-guard')
  assert.equal(def(before.zones[3][0]).id, 'emp-nagne')
  assert.equal(def(before.zones[6][0]).id, 'emp-recruit')
  assert.equal(before.definitions[before.zones[1][1]], 0)
  for (const [kind, host, card] of [['equipment', 1, unit.equipment[0]], ['project', 0, state.players[0].project]]) {
    const edge = before.edges.find(([s, , k]) => s === before.zones[0][host] && DEFINITION_EDGE_TYPES[k] === kind)
    assert.equal(def(edge[1]).id, card.cardId)
  }
  state.players[1].hand[0].cardId = 'emp-guard'
  state.players[1].deck.reverse()
  enemy.cardId = 'emp-nagne'
  assert.deepEqual(encode(state), before)
  state.players[0].opponentHandRevealed = true
  const revealed = encode(state)
  const hand = revealed.edges.filter(([, , k]) => DEFINITION_EDGE_TYPES[k] === 'revealedHand')
  assert.deepEqual(hand.map(([, i]) => table.records[revealed.definitions[i] - 1].id), state.players[1].hand.map(c => c.cardId))
})

test('a learned input distinguishes death timing and aura magnitude, independent of catalog index', () => {
  const draw = { type: 'draw', amount: 1 }, heal = { type: 'heal', amount: 3 }
  const cards = [draw, heal].map((effect, i) => ({ id: String(i), effects: [
    { ...effect, trigger: 'onDeath' }, { ...[heal, draw][i], trigger: 'onPlay' },
  ], auras: [{ type: 'stat', attack: i + 1 }] }))
  const schema = definitionTable(cards, [])
  const weights = Array(schema.columns.length * 2).fill(0)
  weights[2 * schema.columns.indexOf(JSON.stringify(['value', ['card', 'effects', 0, 'type'], 'draw']))] = 1
  weights[2 * schema.columns.indexOf(JSON.stringify(['value', ['card', 'auras', 0, 'attack']])) + 1] = 1
  const zeros = n => Array(n).fill(0)
  const fn = compileEntities({
    method: 'attention', width: 2, heads: 1, epsilon: 1e-5, columns: ATTACK_COLUMNS,
    definitions: { ...schema, weights }, relations: { types: DEFINITION_EDGE_TYPES, weights: zeros(DEFINITION_EDGE_TYPES.length) },
    matrices: [zeros(ATTACK_COLUMNS.length * 2), zeros(20), zeros(12), zeros(4), zeros(8), zeros(8)],
  }, 1)
  const values = { tokens: [zeros(ATTACK_COLUMNS.length)], edges: [], zones: [[0], [], [], [], [], [], []], refs: [[0, -1]] }
  const read = id => [...fn({ ...values, definitions: [id] }, 1).tokens[0]]
  assert.deepEqual(read(1), [1, Math.fround(Math.log(2))])
  assert.deepEqual(read(2), [0, Math.fround(Math.log(3))])
  assert.deepEqual(read(0), [0, 0])
  assert.throws(() => fn(values, 1), /bindings/)
})
