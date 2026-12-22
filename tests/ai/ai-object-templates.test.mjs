import test from 'node:test'
import assert from 'node:assert/strict'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { objectTable } from '../../scripts/ai-training/policy/objects/templates.ts'
import { compileDefinitions } from '../../scripts/ai-training/policy/attention.ts'

function vector(cards, pool = cards, literal = false) {
  const table = objectTable(cards, [], literal, pool)
  const weights = table.columns.flatMap(name => {
    const seed = Array.from(name).reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0) | 0, 0)
    return [Math.sin(seed), Math.cos(seed), Math.sin(seed * 2)].map(x => x / 10)
  })

  return compileDefinitions({ ...table, weights }, 3)[1]
}

test('E11 전체 카탈로그에서 종류 키는 연결에만 사용하거나 별도 입력한다', () => {
  const table = objectTable(officialCards, officialHeroes, false)
  assert.equal(table.records.length, officialCards.length + officialHeroes.length)
  const ids = table.records.map(r => r.id)
  assert.deepEqual(table.columns.filter(name => ids.some(id => name.includes(id))), [])
  const tutor = table.records.find(r => r.id === 'association-arakin-call')
  assert.deepEqual(tutor.references.map(ref => ref.id), ['association-arakin'])
  assert.ok(table.columns.some(key => key.includes('producer/searchCard')))
  assert.ok(!table.columns.some(key => key.includes('discoveryOrder')))
  assert.ok(!table.columns.some(key => key.startsWith('via/pool/') || key.startsWith('via/via/pool/')))
  const clue = table.records.find(record => record.id === 'neutral-clue-record')
  assert.ok(clue.references.some(ref => ref.id === clue.id && ref.exclude))
  assert.equal(clue.features.length, 2)
})

test('E11 조건 쌍과 실행 순서, 순환 참조, 두 단계 아래의 변경을 구분한다', () => {
  const chain = ['a', 'b', 'c'].map((id, i, ids) => ({ id, cost: 1, effects: [
    { type: 'summon', cardId: ids[(i + 1) % ids.length] },
    { type: 'draw', amount: 1, conditions: [{ type: 'x', value: 2 }, { type: 'y', value: 3 }] },
  ] }))
  const base = vector(chain)
  const renamed = JSON.parse(JSON.stringify(chain).replaceAll('"b"', '"new-id"'))
  assert.deepEqual(vector(renamed), base)
  assert.notDeepEqual(vector(renamed, [], true), vector(chain, [], true))
  chain[2].cost++
  assert.notDeepEqual(vector(chain), base)
  chain[2].cost--
  chain[0].effects.reverse()
  assert.notDeepEqual(vector(chain), base)
  chain[0].effects.reverse()
  const [x, y] = chain[0].effects[1].conditions
  x.value = 3
  y.value = 2
  assert.notDeepEqual(vector(chain), base)
})

test('발견은 전체 후보 정의로 확장하지 않고 공식 풀에 속하는 카드만 요약한다', () => {
  const source = { id: 'a', collectible: false, effects: [{ type: 'discoverCard' }] }
  const card = { id: 'b', type: 'unit', cost: 3, effects: [] }
  const cards = [source, card]
  const empty = vector(cards, [])
  assert.deepEqual(vector(cards, [source]), empty)
  assert.notDeepEqual(vector(cards), empty)
  assert.deepEqual(objectTable(cards, [], false, cards).records[0].references, [])
})

test('상위 배치 칸과 안쪽 실행 순서를 더하지 않고 서로 다른 효과로 인코딩한다', () => {
  const card = structuredClone(officialCards.find(c => c.id === 'principia-engineer-heart-united-star'))
  const before = vector([card])
  const third = card.effects[2].effects
  const fifth = card.effects[4].effects
  const heal = third[1]
  third[1] = fifth[0]
  fifth[0] = heal
  const after = vector([card])
  assert.ok(before.some((v, i) => Math.abs(v - after[i]) > 1e-5))
})

test('참조 필드의 포함과 제외, 2단계 참조의 상위 효과가 구별된다', () => {
  const cards = [{ id: 'source', effects: [{ type: 'searchCard', cardId: 'one', filter: { excludeCardId: 'two' } }] },
    { id: 'one', cost: 1 }, { id: 'two', cost: 4 }]
  const before = vector(cards)
  cards[0].effects[0].cardId = 'two'
  cards[0].effects[0].filter.excludeCardId = 'one'
  assert.notDeepEqual(vector(cards), before)
  const pair = [{ id: 'first', effects: [{ type: 'summon', cardId: 'one' }] },
    { id: 'second', effects: [{ type: 'summon', cardId: 'two' }] }]
  const root = { id: 'root', effects: pair.map(card => ({ type: 'createCard', cardId: card.id })) }
  const chain = [root, ...pair, ...cards.slice(1)]
  const earlier = vector(chain)
  root.effects.reverse()
  const later = vector(chain)
  assert.ok(earlier.some((v, i) => Math.abs(v - later[i]) > 1e-5))
})

test('대상 키는 이름이 바뀌어도 같고 같은 대상을 재사용하는지에 따라 달라진다', () => {
  function rules(a, b) {
    return [{ id: 'unit', equip: { targetKey: a }, effects: [
      { type: 'buff', targetKey: a }, { type: 'connect', requiresTargetKey: a, secondaryTargetKey: b },
    ] }]
  }
  for (const literal of [true, false]) {
    assert.deepEqual(vector(rules('abc', 'def'), [], literal), vector(rules('a', 'b'), [], literal))
    assert.notDeepEqual(vector(rules('a', 'a'), [], literal), vector(rules('a', 'b'), [], literal))
    const [unit] = rules('a', 'b')
    const shuffled = Object.fromEntries(Object.entries(unit).reverse())
    shuffled.effects = unit.effects.map(effect => Object.fromEntries(Object.entries(effect).reverse()))
    assert.deepEqual(vector([unit], [], literal), vector([shuffled], [], literal))
    const table = objectTable(officialCards, officialHeroes, literal)
    assert.ok(!table.columns.some(key => /argetKey=|aiScore|catalogOrder|opponentOnly/.test(key)))
  }
})

test('무작위 생성은 발견 풀과 달리 전투 카탈로그 및 생성 전용 필터를 사용한다', () => {
  const source = { id: 'source', tags: [], effects: [{ type: 'createRandomCard', filter: { tag: 'generated' } }] }
  const token = { id: 'token', cost: 2, type: 'unit', collectible: false, tags: ['generated'] }
  assert.notDeepEqual(vector([source], []), vector([source, token], []))
  source.effects[0].type = 'discoverCard'
  assert.deepEqual(vector([source], []), vector([source, token], []))
})
