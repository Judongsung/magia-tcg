import assert from 'node:assert/strict'
import test from 'node:test'
import { bothStarts } from '../../scripts/ai-training/reinforcement/preference/extraction/source.ts'
import { sources } from '../../scripts/ai-training/reinforcement/preference/selection.ts'

test('DAE는 시작 순서를 바꾼 두 판을 같은 분할에 두고 확장 전 대진은 재사용하지 않는다', () => {
  const fixtures = Array.from({ length: 64 }, (_, i) => ({ seed: i + 100, split: i === 10 ? 'test' : 'train' }))
  const source = sources(fixtures, 4)
  assert.deepEqual(new Set(source.map(s => s.split)), new Set(['train', 'validation']))
  const games = source.flatMap(bothStarts)
  assert.equal(games.length, (64 - 4 - 1) * 2)
  assert.equal(new Set(games.map(g => g.matchId)).size, games.length)
  for (const s of source) {
    const pair = bothStarts(s)
    assert.deepEqual(pair[s.start], s)
    assert.deepEqual(pair.map(g => g.split), [s.split, s.split])
    const firstId = fixtures.indexOf(s.fixture) * 2 + 1
    assert.deepEqual(pair.map(g => g.matchId), [firstId, firstId + 1])
  }
})
