import test from 'node:test'
import assert from 'node:assert/strict'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { usesValue } from '../../src/game/ai/cardEffects.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { compileZonePooling } from '../../scripts/ai-training/policy/attention.ts'
import { definitionIndex } from '../../scripts/ai-training/policy/definitions.ts'
import { entityInputs, ATTACK_COLUMNS } from '../../scripts/ai-training/policy/entities.ts'
import { objectTable } from '../../scripts/ai-training/policy/objects/templates.ts'
import { stateDictionary } from '../../scripts/ai-training/policy/observation.ts'
import { E12_EDGE_TYPES } from '../../scripts/ai-training/policy/spatial.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const table = objectTable(officialCards, officialHeroes, false)
const catalog = definitionIndex(table)
const power = 'krapadila-eternal-flame-power'
const ember = 'krapadila-undying-ember'
const revelation = 'suwume-divine-revelation'

function encode(state, dict = stateDictionary(undefined, true, true, true)) {
  const { candidates } = policyActions(state, 0)
  const { entities } = entityInputs(state, 0, candidates, ATTACK_COLUMNS, true, catalog, dict)
  const links = (from, name) => entities.edges.filter(([a, , t]) => from === a && E12_EDGE_TYPES[t] === name).map(e => e[1])
  const names = (from, edge) => links(from, edge).map(i => table.records[entities.definitions[i] - 1]?.id)

  return { links, names, zones: entities.zones, entities, columns: dict.columns }
}

function position(id) {
  const state = scenario(id)
  state.active = 0
  state.players[0].deck = []

  return state
}

test('E12 distinguishes potential and active damage rules from explicit generator references', () => {
  const state = position(power)
  for (const cardId of ['krapadila-eternal-brazier', ember, ember, 'krapadila-open-brazier', 'krapadila-flame-bearer']) {
    state.players[0].hand.push({ cardId, instanceId: state.nextInstanceId++ })
  }
  const before = encode(state)
  const [spell, generator] = before.zones[2]
  assert(before.names(generator, 'references').includes(ember))
  assert.deepEqual(before.names(spell, 'potentialModifier').sort(), ['krapadila-open-brazier', ember])
  assert.deepEqual(before.names(spell, 'references'), [])
  const card = state.players[0].hand.shift()
  state.players[0].graveyard.push(card)
  state.valueModifiers = [{ owner: 0, modifier: officialCards.find(c => c.id === power).effects[0].modifier,
    source: { ...card, owner: 0, effectPath: 'effects/0' } }]
  const after = encode(state)
  const [node] = after.links(after.zones[0][0], 'activeEffect')
  assert.deepEqual(after.names(node, 'activeModifier').sort(), ['krapadila-open-brazier', ember])
  assert.deepEqual(after.links(node, 'effectSource'), [after.zones[3].at(-1)])
  assert.deepEqual(after.links(after.zones[3].at(-1), 'potentialModifier'), [])
})

test('E12 poison sees both visible sides but no hidden enemy hand or concealed identity', () => {
  const state = position(revelation)
  const poison = 'suwume-cultist'
  addUnit(state, 0, poison)
  const enemy = addUnit(state, 1, poison)
  const ids = () => {
    const x = encode(state)
    return x.names(x.zones[2][0], 'potentialModifier').filter(name => name === poison)
  }
  assert.equal(ids().length, 2)
  enemy.concealedCost = 3
  state.players[1].hand = [{ cardId: poison, instanceId: state.nextInstanceId++ }]
  assert.equal(ids().length, 1)
  const before = encode(state).entities
  state.players[1].hand[0].cardId = 'emp-guard'
  enemy.equipment = [{ cardId: 'emp-guard', instanceId: state.nextInstanceId++ }]
  assert.deepEqual(encode(state).entities, before)
})

test('E12 reserves both reaction recipients and rejects unknown modifier kinds', () => {
  const state = position(power)
  state.players[0].turnReactions = [{
    source: state.players[0].hand[0], owner: 0, path: 'effects/0', trigger: 'onDeath', effects: [],
  }]
  const { columns } = encode(state)
  for (const side of ['self', 'other']) {
    assert(columns.includes('player/turnReactions/0/recipient="' + side + '"'))
  }
  const card = { effects: [{ type: 'buff', health: 2 }] }
  assert.equal(usesValue(card, { value: 'buffHealth' }), true)
  assert.equal(usesValue(card, { value: 'futureModifier' }), false)
})

test('E12 source edges follow visible instances without adding pile indices or missing the other side', () => {
  const state = position('emp-guard')
  const unit = addUnit(state, 0, 'emp-guard')
  const source = { instanceId: state.nextInstanceId++, cardId: 'suwume-cultist' }
  state.players[1].graveyard.push(source)
  unit.statuses = { explosivePoison: { applier: 0, stacks: 1, duration: null, sourceId: source.instanceId } }
  const first = encode(state)
  assert(first.columns.includes('unit/statuses/explosivePoison/applier="other"'))
  unit.statuses.explosivePoison.applier = 1
  const dict = stateDictionary(first.columns, true, true, true)
  state.players[1].graveyard.unshift(...Array.from({ length: 37 }, () => ({
    instanceId: state.nextInstanceId++, cardId: 'suwume-cultist',
  })))
  const after = encode(state, dict)
  assert.deepEqual(after.links(after.zones[0][1], 'effectSource'), [after.zones[5][37]])
  assert(!after.columns.some(c => /grave\.\d+/.test(c)))
  assert.deepEqual(after.entities.untrainedColumns ?? [], [])
})

test('E12 zone readout preserves empty zones and distinguishes duplicated members', () => {
  const spec = { queries: [0, 0, 0, 0], output: Array(28).fill(0) }
  const tokens = [new Float32Array([1, 2, 3, 4]), new Float32Array([1, 2, 3, 4])]
  const run = ids => {
    const mean = ids.length ? tokens[0].slice() : new Float32Array(4)
    compileZonePooling(spec, 1, 4, 2, 1e-5)(0, ids, tokens, mean)
    return mean
  }
  assert.deepEqual(run([0, 1]), tokens[0])
  spec.output[4] = 1
  spec.output[12] = 1
  assert.deepEqual(run([]), new Float32Array(4))
  assert(Math.abs(run([0, 1])[0] - 1 - Math.log(3)) < 1e-6)
  assert(Math.abs(run([0, 1])[1] - 2 - Math.log(2)) < 1e-6)
  assert.notDeepEqual(run([0]), run([0, 1]))
})
