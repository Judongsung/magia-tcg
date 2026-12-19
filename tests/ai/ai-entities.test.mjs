import assert from 'node:assert/strict'
import test from 'node:test'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { BOARD_COLUMNS, entityInputs, ENTITY_COLUMNS, zoneCount } from '../../scripts/ai-training/policy/entities.ts'
import { encodeCandidates } from '../../scripts/ai-training/policy/features.ts'
import { compileActionAttention, compileEntities } from '../../scripts/ai-training/policy/attention.ts'

function inputs(state) {
  const { candidates } = policyActions(state, 0)
  const { rows, entities } = entityInputs(state, 0, candidates)
  assert.deepEqual(rows, encodeCandidates(state, 0, candidates))
  assert.equal(entities.refs.length, candidates.length)

  return entities
}

test('행동 Attention은 선택한 참조 집합만 읽고 후보 순서를 보존한다', () => {
  const spec = { method: 'attention', width: 2, heads: 1, epsilon: 1e-5 }
  const identity = [1, 0, 0, 1]
  const matrices = [identity, [...identity, ...identity], identity]
  const compile = method => compileActionAttention({ ...spec, actions: { method, matrices } }, 2)
  const a = [1, 0]
  const b = [0, 1]
  const run = (mix, actions, token) => {
    const rows = actions.map(row => Float32Array.from(row))
    mix(rows, [Float32Array.from(token)])

    return rows
  }
  const self = compile('self')
  const cross = compile('cross')
  assert.deepEqual(run(self, [a, b], a), run(self, [b, a], b).reverse())
  assert.notDeepEqual(run(self, [a, b], a)[0], run(self, [a, a], a)[0])
  assert.deepEqual(run(cross, [a, b], a)[0], run(cross, [a, a], a)[0])
  assert.notDeepEqual(run(cross, [a, b], a)[0], run(cross, [a, b], b)[0])
  assert.throws(() => compile('unknown'))
  assert.throws(() => compileActionAttention({ ...spec, actions: { method: 'self', matrices: [] } }, 2))
})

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
  const { tokens, refs, zones } = inputs(state)
  const pair = refs.find(ids => ids.length === 4)
  assert.ok(pair)
  assert.deepEqual(new Set(pair.slice(2)), new Set(zones[3]))
  assert.equal(tokens.filter(t => t[ENTITY_COLUMNS.indexOf('grave')]).length, 2)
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

test('양쪽 무덤과 유폐는 선택할 카드가 없을 때도 각 소유자 시점으로 구분한다', () => {
  const state = scenario('emp-nagne')
  const card = cardId => ({ instanceId: state.nextInstanceId++, cardId })
  state.players[0].graveyard = [card('emp-nagne'), card('emp-nagne')]
  state.players[1].graveyard = [card('emp-desperate-resistance')]
  state.players[1].exile = [card('emp-nagne'), { ...card('emp-nagne'), returnTurn: state.turn + 2 }]
  const column = key => ENTITY_COLUMNS.indexOf(key)
  for (const owner of [0, 1]) {
    const { tokens, zones } = entityInputs(state, owner, []).entities
    assert.deepEqual(zones.slice(3).map(ids => ids.length), owner ? [1, 2, 2, 0] : [2, 0, 1, 2])
    const [grave, exile, other] = owner ? [zones[5], zones[4], zones[3]] : [zones[3], zones[6], zones[5]]
    assert.equal(tokens[grave[0]][column('enemyPile')], owner)
    assert.equal(tokens[other[0]][column('enemyPile')], 1 - owner)
    assert.equal(tokens[grave[0]][column('pileSize')], 2 * tokens[other[0]][column('pileSize')])
    assert.equal(tokens[other[0]][column('type.spell')], 1)
    assert.equal(tokens[exile[0]][column('type.unit')], 1)
    assert.deepEqual(exile.map(i => tokens[i][column('scheduledReturn')]), [0, 1])
    assert.ok(tokens[exile[1]][column('returnIn')] > 0)
  }
  state.turn += 2
  const { zones, tokens } = inputs(state)
  assert.equal(tokens[zones[6][1]][column('returnIn')], 0)
  assert.equal(tokens[zones[6][1]][column('scheduledReturn')], 1)
})

test('기존 모델은 영역을 추가하기 전과 같은 입력을 사용한다', () => {
  const state = scenario('emp-nagne')
  const oldInput = () => entityInputs(state, 0, [], BOARD_COLUMNS).entities
  const before = oldInput()
  state.players[1].graveyard.push({ instanceId: state.nextInstanceId++, cardId: 'emp-recruit' })
  assert.deepEqual(oldInput(), before)
  assert.equal(before.zones.length, 3)
  assert.equal(before.tokens[0].length, BOARD_COLUMNS.length)
})

test('정책망은 스키마 불일치와 객체 입력 누락을 거부한다', () => {
  const spec = { method: 'mean', columns: ENTITY_COLUMNS, width: 2, heads: 1, epsilon: 1e-5,
    matrices: [Array(2 * ENTITY_COLUMNS.length).fill(0), Array(2 * (zoneCount(ENTITY_COLUMNS) + 3)).fill(0)] }
  assert.throws(() => compileEntities({ ...spec, columns: [] }, 1))
  const predict = compileEntities(spec, 1)
  assert.throws(() => predict(undefined, 1))
  const data = inputs(scenario('emp-nagne'))
  assert.equal(predict(data, data.refs.length).offsets.length, data.refs.length)
  assert.throws(() => predict({ ...data, zones: data.zones.slice(0, 3) }, data.refs.length))
})
