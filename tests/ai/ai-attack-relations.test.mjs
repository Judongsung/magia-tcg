import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { ATTACK_COLUMNS, RELATION_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { ATTACK_EDGE_TYPES, EDGE_TYPES } from '../../scripts/ai-training/policy/relations.ts'
import { compileEntities } from '../../scripts/ai-training/policy/attention.ts'

function inspect(state) {
  const owner = state.active
  const { candidates } = policyActions(state, owner)
  const before = entityInputs(state, owner, candidates, RELATION_COLUMNS, true)
  const { rows, entities } = entityInputs(state, owner, candidates, ATTACK_COLUMNS, true)
  const { tokens, zones, edges } = entities
  assert.deepEqual(rows, before.rows)
  assert.deepEqual({ ...entities, tokens: tokens.map(t => t.slice(0, RELATION_COLUMNS.length)),
    edges: edges.filter(e => e[2] < EDGE_TYPES.length) }, before.entities)
  const features = (slot = 0) => tokens[zones[0][slot + 1]].slice(RELATION_COLUMNS.length)
  const links = edges.filter(e => e[2] >= EDGE_TYPES.length).map(([a, b, k]) => [a, b, ATTACK_EDGE_TYPES[k]])

  return { features, links, zones, entities }
}

test('소환 시점과 속공·돌진에 따라 영웅과 하수인 공격 가능 여부를 각각 표시한다', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 0, 'emp-guard')
  unit.summonedTurn = state.turn
  addUnit(state, 1, 'emp-guard')
  assert.deepEqual(inspect(state).features(), [1, 0, 0])
  unit.tags = ['rush']
  assert.deepEqual(inspect(state).features(), [1, 0, 1])
  unit.tags = ['charge']
  assert.deepEqual(inspect(state).features(), [1, 1, 1])
  unit.attacked = true
  assert.deepEqual(inspect(state).features(), [1, 0, 0])
  unit.attacked = false
  unit.summonedTurn--
  unit.statuses = { cooling: { stacks: 1, duration: 2, applier: 1, sourceId: 1 } }
  assert.deepEqual(inspect(state).features(), [0, 0, 0])
})

test('두 좌석에서 도발·은신·연결을 반영해 실제로 지정할 수 있는 대상만 양방향으로 연결한다', () => {
  for (const side of [0, 1]) {
    const state = scenario('emp-guard')
    state.active = side
    const source = addUnit(state, side, 'emp-guard')
    const taunt = addUnit(state, 1 - side, 'emp-guard', ['taunt'])
    const other = addUnit(state, 1 - side, 'emp-recruit')
    addUnit(state, 1 - side, 'emp-recruit', ['stealth'])
    const { links, zones: [own, enemy] } = inspect(state)
    const pair = i => [[own[1], enemy[i], 'attackUnit'], [enemy[i], own[1], 'attackUnit.reverse']]
    assert.deepEqual(links, pair(1))
    source.links = [other.instanceId]
    assert.deepEqual(inspect(state).links, pair(2))
    delete source.links
    taunt.tags = []
    assert.deepEqual(inspect(state).links, [...pair(1), ...pair(2),
      [own[1], enemy[0], 'attackHero'], [enemy[0], own[1], 'attackHero.reverse']])
  }
})

test('공격 가능한 하수인을 맞바꾸면 개별 객체와 관계가 달라지고 비공개 상대의 정체는 노출되지 않는다', () => {
  const state = scenario('emp-royal-guard-captain')
  const first = addUnit(state, 0, 'emp-guard', ['royal-guard'])
  const second = addUnit(state, 0, 'principia-automaton-assembler', ['automaton'])
  const hidden = addUnit(state, 1, 'emp-guard')
  hidden.concealedCost = 2
  second.summonedTurn = state.turn
  const a = inspect(state)
  hidden.cardId = 'emp-recruit'
  hidden.health = 12
  assert.deepEqual(inspect(state).entities, a.entities)
  second.summonedTurn--
  first.summonedTurn = state.turn
  const b = inspect(state)
  assert.deepEqual(a.features(0), b.features(1))
  assert.deepEqual(a.features(1), b.features(0))
  assert.notDeepEqual(a.features(0), b.features(0))
  assert.notDeepEqual(a.links, b.links)
  assert.throws(() => compileEntities({ columns: ATTACK_COLUMNS, method: 'attention',
    relations: { types: EDGE_TYPES } }, 1), /Invalid entity relations/)
})
