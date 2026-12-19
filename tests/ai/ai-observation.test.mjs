import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { applyStatBuff, grantTag, refreshAuras } from '../../src/game/battle/board/auras.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { consequences } from '../../scripts/ai-training/policy/consequences.ts'
import { definitionIndex, definitionTable } from '../../scripts/ai-training/policy/definitions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { stateDictionary, stateRows } from '../../scripts/ai-training/policy/observation.ts'
import { STATE_EDGE_TYPES } from '../../scripts/ai-training/policy/relations.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const catalog = definitionIndex(definitionTable(officialCards, officialHeroes))
const dictionary = stateDictionary()

function encode(state, vocabulary = dictionary) {
  const { candidates } = policyActions(state, 0)

  return entityInputs(state, 0, candidates, ATTACK_COLUMNS, true, catalog, vocabulary)
}

function values(input, token) {
  return Object.fromEntries([...input.snapshot.get(token)].map(([key, value]) => [dictionary.columns[key], value]))
}

test('equal stats distinguish permanent, expiring, different sources and keyword origins', () => {
  function buff(duration, index) {
    const state = scenario('emp-guard')
    const unit = addUnit(state, 0, 'emp-guard')
    const source = addUnit(state, 0, 'emp-recruit')
    applyStatBuff(state, 0, unit, 2, 2, duration, { ...source, owner: 0, effectPath: 'effects.' + index })
    refreshAuras(state)
    grantTag(unit, 'cleave')

    return encode(state)
  }
  const permanent = buff(undefined, 1)
  const temporary = buff(1, 1)
  const token = permanent.entities.zones[0][1]
  const first = values(permanent, token), second = values(temporary, token)
  assert.equal(first['unit/attack'], second['unit/attack'])
  assert.equal(first['unit/health'], second['unit/health'])
  assert.equal(first['unit/permanentTags="cleave"'], 1)
  assert.equal(second['unit/statModifiers/0/remainingTurns'], 2)
  assert.equal(second['unit/statModifiers/0/source/reference="self.board.2"'], 1)
  for (const variant of [permanent, buff(2, 1), buff(1, 2)]) {
    assert.notDeepEqual(temporary.entities.state, variant.entities.state)
    assert.ok(stateRows(temporary.snapshot, variant.snapshot).length)
  }
})

test('link and attack interception connect specific endpoints in both directions', () => {
  const state = scenario('emp-guard')
  const a = addUnit(state, 0, 'emp-guard')
  const b = addUnit(state, 0, 'emp-recruit')
  const c = addUnit(state, 1, 'emp-guard')
  a.links = [c.instanceId]
  c.links = [a.instanceId]
  a.attackProtectorId = b.instanceId
  const { entities: { zones, edges } } = encode(state)
  const [, first, second] = zones[0], enemy = zones[1][1]
  for (const [target, kind] of [[enemy, 'link'], [second, 'protector']]) {
    assert.ok(edges.some(([i, j, k]) => i === first && j === target && STATE_EDGE_TYPES[k] === kind))
    assert.ok(edges.some(([i, j, k]) => i === target && j === first && STATE_EDGE_TYPES[k] === kind + '.reverse'))
  }
})

test('public nested values survive without a per-mechanic list, including zero and negative effects', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 1, 'emp-guard')
  const player = state.players[1]
  player.project = { instanceId: state.nextInstanceId++, cardId: 'cult-altar-project', baseline: 0, progress: 2 }
  player.stats.cardsDiscarded = 2
  player.fatigue = 4
  player.statuses.poison = { stacks: 3, duration: null, sourceId: unit.instanceId, applier: 1 }
  unit.statuses = { cooling: { stacks: 1, duration: 2, applier: 0, sourceId: 12345 } }
  unit.extraMechanic = { stacks: 0, modifiers: [{ attack: -2 }] }
  const input = encode(state)
  const [hero, target] = input.entities.zones[1]
  const side = values(input, hero), card = values(input, target)
  assert.equal(side['player/project/progress'], 3)
  assert.equal(side['player/stats/cardsDiscarded'], 3)
  assert.equal(side['player/fatigue'], 5)
  assert.equal(side['player/statuses/poison/stacks'], 4)
  assert.equal(card['unit/statuses/cooling/duration'], 3)
  assert.equal(card['unit/extraMechanic/stacks'], 1)
  assert.equal(card['unit/extraMechanic/modifiers/0/attack'], -2)
  assert.equal(JSON.stringify(dictionary.columns).includes('12345'), false)
  assert.deepEqual(stateRows(input.snapshot, input.snapshot), [])
  delete unit.extraMechanic
  const delta = stateRows(encode(state).snapshot, input.snapshot)
  assert.deepEqual(delta, [[target, [dictionary.index('unit/extraMechanic/stacks'), -1,
    dictionary.index('unit/extraMechanic/modifiers/#'), -2, dictionary.index('unit/extraMechanic/modifiers/0/attack'), 2]]])
})

test('secrets and draw order do not enter observations, revealed cards and deck buffs do', () => {
  const state = scenario('emp-guard')
  const enemy = addUnit(state, 1, 'emp-recruit')
  enemy.concealedCost = 2
  const before = encode(state).entities
  state.seed++
  state.randomState++
  state.nextInstanceId += 17
  state.players[0].deck.reverse()
  state.players[1].hand[0].cardId = 'emp-nagne'
  state.players[1].deck[0].cardId = 'emp-nagne'
  enemy.cardId = 'emp-guard'
  enemy.attack += 10
  grantTag(enemy, 'overwhelm')
  assert.deepEqual(encode(state).entities, before)
  state.players[0].opponentHandRevealed = true
  const revealed = encode(state).entities.state
  state.players[1].hand[0].cardId = 'emp-guard'
  assert.notDeepEqual(encode(state).entities.state, revealed)
  state.players[0].opponentHandRevealed = false
  state.players[0].deck[0].statModifiers = [{ attack: 1, health: 1 }]
  assert.notDeepEqual(encode(state).entities.state, before.state)
})

test('an inference-only field retains its path without mutating the trained schema', () => {
  const state = scenario('emp-guard')
  const original = stateDictionary()
  encode(state, original)
  const frozen = stateDictionary(Object.freeze(original.columns))
  state.players[0].stats.extraCounter = 4
  const { entities } = encode(state, frozen)
  assert.deepEqual(entities.untrainedColumns, ['player/stats/extraCounter'])
  assert.equal(frozen.columns.length, original.columns.length + 1)
})

test('real enchantment and aura outcomes remain separate from pre-action input', () => {
  const state = scenario('neutral-reinforcement')
  const ally = addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'neutral-lord-fondue')
  ally.equipment = [{ instanceId: state.nextInstanceId++, cardId: 'cult-devotee-contract' }]
  refreshAuras(state)
  const input = encode(state)
  const { zones } = input.entities
  const target = zones[0][1]
  const before = values(input, target)
  assert.equal(before['unit/auraTags="taunt"'], 1)
  assert.equal(before['unit/equipment/0/cardId="cult-devotee-contract"'], 1)
  assert.equal(before['unit/tags="shield"'], undefined)
  const { candidates } = policyActions(state, 0)
  const cast = candidates.find(({ action }) => action.choices?.reinforcementTarget === ally.instanceId)
  const [result] = consequences(state, 0, [cast.action], zones, dictionary, input.snapshot)
  const changes = result.state.find(([id]) => id === target)[1]
  const delta = new Map()
  for (let i = 0; i < changes.length; i += 2) delta.set(dictionary.columns[changes[i]], changes[i + 1])
  assert.equal(delta.get('unit/attack'), 2)
  assert.equal(delta.get('unit/tags="shield"'), 1)
  assert.equal(delta.get('unit/permanentTags="shield"'), 1)
  assert.deepEqual(encode(state).entities, input.entities)
})

test('scheduled effects preserve the affected side and mask a concealed enemy source', () => {
  const state = scenario('emp-guard')
  const own = state.players[0]
  const other = addUnit(state, 1, 'emp-recruit')
  const scheduled = { kind: 'trigger', trigger: 'turnStart', owner: 0, context: { sourceOwner: 1 },
    source: { cardId: other.cardId, instanceId: other.instanceId }, effects: [{ type: 'changeMana', amount: -1 }] }
  own.nextTurnStartEffects = [scheduled]
  const input = encode(state)
  const hero = values(input, input.entities.zones[0][0])
  assert.equal(hero['player/nextTurnStartEffects/0/source/owner="other"'], 1)
  assert.equal(hero['player/nextTurnStartEffects/0/recipient="self"'], 1)
  assert.equal(hero['player/nextTurnStartEffects/0/effects/0/amount'], -1)
  other.concealedCost = 1
  const hidden = encode(state)
  scheduled.effects[0].amount = -2
  assert.deepEqual(encode(state).entities, hidden.entities)
  delete other.concealedCost
  assert.notDeepEqual(encode(state).entities.state, input.entities.state)
})
