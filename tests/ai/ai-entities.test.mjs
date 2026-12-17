import assert from 'node:assert/strict'
import test from 'node:test'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { entityInputs, ENTITY_COLUMNS } from '../../scripts/ai-training/policy/entities.ts'
import { encodeCandidates } from '../../scripts/ai-training/policy/features.ts'
import { compileEntities } from '../../scripts/ai-training/policy/attention.ts'

function inputs(state) {
  const { candidates } = policyActions(state, 0)
  const { rows, entities } = entityInputs(state, 0, candidates)
  assert.deepEqual(rows, encodeCandidates(state, 0, candidates))
  assert.equal(entities.refs.length, candidates.length)

  return entities
}

test('상대의 비공개 카드, 덱 순서, 난수를 바꿔도 객체 입력은 같다', () => {
  const state = scenario('emp-recruit')
  addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-nagne')
  enemy.concealedCost = 3
  const snapshot = inputs(state)
  assert.ok(snapshot.tokens.some(t => t[ENTITY_COLUMNS.indexOf('tag.unidentified')]))
  enemy.attack = 20
  enemy.cardId = 'emp-nagne-duo'
  state.players[1].hand[0].cardId = 'emp-nagne-duo'
  state.randomState++
  for (const player of state.players) player.deck.reverse()
  assert.deepEqual(inputs(state), snapshot)
  assert.ok(!ENTITY_COLUMNS.some(key => key.includes('undefined')))
})

test('같은 하수인의 배치 후보는 출처를 공유하고 빈칸과 강화 사본은 따로 참조한다', () => {
  const state = scenario('emp-nagne')
  state.players[0].hand.push({ instanceId: state.nextInstanceId++, cardId: 'emp-nagne', statModifiers: [{ attack: 1, health: 1 }] })
  const { refs, tokens, zones } = inputs(state)
  const placements = refs.filter(([, slot]) => slot >= 0)
  assert.equal(new Set(placements.map(([id]) => id)).size, 2)
  assert.equal(new Set(placements.map(([, slot]) => slot)).size, 6)
  const position = ENTITY_COLUMNS.indexOf('position')
  assert.ok(tokens[zones[0][1]][position] < tokens[zones[0].at(-1)][position])
  assert.ok(tokens[zones[1][1]][position] > tokens[zones[1].at(-1)][position])
  const powers = new Set(placements.map(([id]) => tokens[id][ENTITY_COLUMNS.indexOf('attack')]))
  assert.equal(powers.size, 2)
})

test('결사 항쟁의 두 부활 대상은 각자 등장 효과를 유지한 채 참조된다', () => {
  const state = scenario('emp-desperate-resistance')
  state.players[0].graveyard = ['emp-nagne', 'emp-nagne-duo'].map(cardId => ({ instanceId: state.nextInstanceId++, cardId }))
  const { tokens, refs } = inputs(state)
  const pair = refs.find(ids => ids.length === 4)
  assert.ok(pair)
  assert.deepEqual(pair.slice(2).map(id => tokens[id][ENTITY_COLUMNS.indexOf('trigger.onEnter')]).sort(), [0, 1])
})

test('버리기 대상으로도 참조하는 패의 하수인은 할인된 현재 비용을 사용한다', () => {
  const state = scenario('krapadila-flame-awakening')
  const hand = state.players[0].hand
  hand.push({ cardId: 'emp-nagne-duo', instanceId: state.nextInstanceId++ })
  const cost = ENTITY_COLUMNS.indexOf('cost')
  const { tokens, zones, refs } = inputs(state)
  const target = zones[2][1]
  assert.ok(refs.some(ids => ids.slice(2).includes(target)))
  hand[1].handCostReduction = 1
  assert.ok(inputs(state).tokens[target][cost] < tokens[target][cost])
})

test('정책망은 스키마 불일치와 객체 입력 누락을 거부한다', () => {
  const spec = { method: 'mean', columns: ENTITY_COLUMNS, width: 2, heads: 1, epsilon: 1e-5,
    matrices: [Array(2 * ENTITY_COLUMNS.length).fill(0), Array(12).fill(0)] }
  assert.throws(() => compileEntities({ ...spec, columns: [] }, 1))
  assert.throws(() => compileEntities(spec, 1)(undefined, 1))
})
