import assert from 'node:assert/strict'
import test from 'node:test'
import { cardStatistics, STAT_TYPES } from '../../src/ui/development/statistics/cardStatistics.ts'

test('카드 통계의 세력·종류 합계와 마나 구간이 같은 공식 카드 집합을 센다', () => {
  const cards = [
    { id: 'guard', faction: 'empire', type: 'unit', cost: 2, tags: ['unique', 'lead'] },
    { id: 'neutral', faction: 'neutral', type: 'unit', cost: 10, tags: ['unique'] },
    { id: 'token', faction: 'empire', type: 'unit', cost: 2, collectible: false, tags: [] },
    { id: 'boss', faction: 'npc', type: 'spell', cost: 150, tags: [] },
    { id: 'coin', faction: 'system', type: 'spell', cost: 0, tags: [] },
  ]
  const buildable = cardStatistics(cards, false, null, null, null, null)
  assert.deepEqual(buildable.matching.map(card => card.id), ['guard', 'neutral'])
  assert.equal(buildable.matrix.at(-1).total, 2)
  assert.equal(buildable.costs.length, 11)
  assert.equal(buildable.costs[0], 0)
  assert.deepEqual(cardStatistics(cards, true, null, null, null, 10).matching.map(card => card.id), ['neutral', 'boss'])
  const selection = cardStatistics(cards, true, 'unique', 'empire', 'unit', 2)
  assert.equal(selection.matrix.at(-1).counts[STAT_TYPES.indexOf('unit')], 2)
  assert.equal(selection.costs.reduce((total, count) => total + count), 1)
  assert.deepEqual(selection.matching.map(card => card.id), ['guard'])
  assert.deepEqual(cardStatistics(cards, true, 'lead', 'npc', null, null).matching, [])
})
