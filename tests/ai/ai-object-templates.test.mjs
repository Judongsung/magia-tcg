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
