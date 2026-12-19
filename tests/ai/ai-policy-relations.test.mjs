import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { entityInputs, ENTITY_COLUMNS, RELATION_COLUMNS } from '../../scripts/ai-training/policy/entities.ts'
import { EDGE_TYPES } from '../../scripts/ai-training/policy/relations.ts'
import { compileEntities } from '../../scripts/ai-training/policy/attention.ts'
import { actionKey } from '../../scripts/ai-training/mistakes/inputs.ts'
import { addStatus } from '../../src/game/battle/board/status.ts'
import { MECHANICS, STATUS } from '../../src/constants/battle/mechanics.ts'

function inspect(state, owner = 0) {
  const { candidates } = policyActions(state, owner)
  const legacy = entityInputs(state, owner, candidates)
  const { entities, rows } = entityInputs(state, owner, candidates, RELATION_COLUMNS)
  const { tokens, zones } = entities

  assert.deepEqual(rows, legacy.rows)
  assert.deepEqual({ ...entities, tokens: tokens.map(t => t.slice(0, ENTITY_COLUMNS.length)) }, legacy.entities)
  assert.ok(tokens.every(t => t.length === RELATION_COLUMNS.length && t.every(Number.isFinite)))

  return (zone, slot, field) => tokens[zones[zone][slot]][RELATION_COLUMNS.indexOf(field)]
}

test('패의 오라 후보와 이미 활성화된 오라의 수혜자를 구별한다', () => {
  const state = scenario('emp-pyeonggang')
  addUnit(state, 0, 'emp-guard', ['royal-guard'])
  addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'emp-royal-guard-captain', ['royal-guard'])
  const value = inspect(state)

  assert.ok(value(0, 1, 'receivesAura') > 0)
  assert.equal(value(0, 2, 'receivesAura'), 0)
  assert.equal(value(0, 3, 'receivesAura'), 0)
  assert.ok(value(0, 3, 'matchesHandAura') > 0)
  assert.equal(value(2, 0, 'handAuraMatches'), 2 * value(0, 1, 'matchesHandAura'))
})

test('혈족 희생과 회수 가능 영역은 별개로 표시하며 검색 성공을 미리 가정하지 않는다', () => {
  const state = scenario('bloodline-reinvitation')
  const entry = cardId => ({ cardId, instanceId: state.nextInstanceId++ })
  state.players[0].exile = [entry('bloodline-natalia')]
  state.players[0].graveyard = [entry('bloodline-coffin-keeper')]
  state.players[1].graveyard = [entry('bloodline-natalia')]
  const before = inspect(state)

  assert.equal(before(2, 0, 'filterMatches'), 0)
  assert.ok(before(2, 0, 'exileMatches') > 0)
  assert.equal(before(2, 0, 'graveMatches'), 0)
  assert.equal(before(5, 0, 'matchesSearch'), 0)
  addUnit(state, 0, 'bloodline-coffin-keeper', ['bloodline'])
  state.players[0].graveyard.push(entry('bloodline-natalia'))
  const after = inspect(state)

  assert.ok(after(2, 0, 'filterMatches') > 0)
  assert.ok(after(0, 1, 'matchedByFilter') > 0)
  assert.ok(after(2, 0, 'graveMatches') > 0)
  assert.ok(after(3, 1, 'matchesSearch') > 0)
  assert.equal(after(3, 0, 'matchesSearch'), 0)
})

test('기술 단계와 현재 조건을 분리해 수석기술자 사용 전에도 단계 차이가 보인다', () => {
  const state = scenario('principia-chief-engineer')
  addUnit(state, 0, 'principia-prototype-turret', ['machine'])
  const values = []
  for (let stacks = 1; stacks <= MECHANICS.TECHNOLOGY_LIMIT; stacks++) {
    addStatus(state.players[0].statuses, STATUS.TECHNOLOGY, 0, 21, 1)
    const value = inspect(state)

    assert.equal(value(0, 0, 'technology'), stacks / MECHANICS.TECHNOLOGY_LIMIT)
    values.push(value(2, 0, 'conditionMet'))
  }
  assert.equal(values[0], values[1])
  assert.ok(values.at(-1) > values[0])
})

test('적 비공개 하수인과 적 패의 정체를 바꿔도 관계 정보가 새지 않는다', () => {
  const state = scenario('hanna-trickster')
  const hidden = addUnit(state, 1, 'emp-pyeonggang', ['royal-guard'])
  hidden.concealedCost = 3
  addUnit(state, 1, 'emp-guard', ['royal-guard'])
  const capture = () => entityInputs(state, 0, [], RELATION_COLUMNS, true)
  const original = capture()

  hidden.cardId = 'principia-engineer-heart-neon'
  hidden.tags = ['machine']
  state.players[1].hand[0].cardId = 'bloodline-reinvitation'
  assert.deepEqual(capture(), original)
})

test('강화 대상 수가 같아도 오라의 출처와 수혜자가 바뀌면 관계가 바뀐다', () => {
  const state = scenario('emp-royal-guard-captain')
  const { hand } = state.players[0]
  hand.push({ cardId: 'principia-production-supervisor', instanceId: state.nextInstanceId++ })
  addUnit(state, 0, 'emp-guard', ['royal-guard'])
  addUnit(state, 0, 'principia-automaton-assembler', ['automaton'])
  function capture() {
    const { candidates } = policyActions(state, 0)
    const selected = candidates.findIndex(c => c.action.instanceId === hand[0].instanceId)
    assert.ok(selected >= 0)
    const result = entityInputs(state, 0, candidates, RELATION_COLUMNS, true)
    const { edges, ...counts } = result.entities

    return { edges, counts, key: actionKey(result, selected) }
  }
  const a = capture()
  const [first, second] = hand
  const card = first.cardId
  first.cardId = second.cardId
  second.cardId = card
  const b = capture()

  assert.deepEqual(a.counts, b.counts)
  assert.notDeepEqual(a.edges, b.edges)
  assert.notEqual(a.key, b.key)
})

test('진영에 따른 좌우와 정면, 희생과 유폐 회수의 방향을 따로 기록한다', () => {
  for (const owner of [0, 1]) {
    const state = scenario('bloodline-reinvitation')
    const p = state.players[owner]
    p.hand = state.players[0].hand.slice()
    if (owner === 1) state.players[0].hand = []
    p.exile.push({ cardId: 'bloodline-natalia', instanceId: state.nextInstanceId++ })
    addUnit(state, owner, 'bloodline-coffin-keeper', ['bloodline'])
    addUnit(state, 1 - owner, 'emp-recruit')
    const { edges, zones } = entityInputs(state, owner, [], RELATION_COLUMNS, true).entities
    const linked = (i, j, name) => edges.some(([a, b, k]) => a === i && b === j && EDGE_TYPES[k] === name)
    const origin = zones[2][0]
    const ally = zones[0][1]
    assert.ok(linked(origin, ally, 'sacrifice'))
    assert.ok(linked(ally, origin, 'sacrifice.reverse'))
    assert.ok(linked(origin, zones[4][0], 'exile'))
    assert.ok(linked(zones[0][2], ally, owner ? 'right' : 'left'))
    assert.ok(linked(ally, zones[1][1], 'facing'))
  }
})

test('관계 가중치는 헤드별 점수에 더하며 잘못된 관계와 누락은 거부한다', () => {
  const cols = RELATION_COLUMNS.length
  const identity = [1, 0, 0, 1]
  const zero = Array(8).fill(0)
  const embed = Array(2 * cols).fill(0)
  embed[0] = embed[cols + 1] = 1
  const matrices = [embed, Array(20).fill(0), [...Array(8).fill(0), ...identity], identity, zero, zero]
  const spec = { method: 'attention', columns: RELATION_COLUMNS, width: 2, heads: 2, epsilon: 1e-5, matrices }
  const data = { tokens: [embed.slice(0, cols), embed.slice(cols)], refs: [], zones: Array.from({ length: 7 }, () => []) }
  const relations = { types: EDGE_TYPES, weights: Array(2 * EDGE_TYPES.length).fill(0) }
  const compile = () => compileEntities({ ...spec, relations }, 1)
  const edges = [[0, 1, 0], [0, 1, 1]]
  const baseline = compileEntities(spec, 1)(data, 0).tokens
  assert.deepEqual(compile()({ ...data, edges }, 0).tokens, baseline)
  relations.weights[0] = relations.weights[2] = Math.log(3)
  const biased = compile()({ ...data, edges }, 0).tokens
  assert.ok(Math.abs(biased[0][0] - 0.2) < 0.001)
  assert.equal(biased[0][1], baseline[0][1])
  assert.deepEqual(biased[1], baseline[1])
  assert.throws(() => compile()(data, 0), /Missing relation/)
  assert.throws(() => compile()({ ...data, edges: [[0, 2, 0]] }, 0), /Invalid relation/)
  relations.types = [...EDGE_TYPES].reverse()
  assert.throws(compile, /Invalid entity relations/)
})
