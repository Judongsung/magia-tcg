import assert from 'node:assert/strict'
import test from 'node:test'
import { checkHeads, correctionGap, orientPair } from '../../scripts/ai-training/reinforcement/dae/screen.ts'

test('기준 정책이 고른 쪽에서 대안을 바라보며 비교 쌍 밖의 선택은 제외한다', () => {
  assert.deepEqual(orientPair(5, 0, 5), { pick: 5, other: 0 })
  assert.deepEqual(orientPair(5, 0, 0), { pick: 0, other: 5 })
  assert.equal(orientPair(5, 0, 1), null)
  assert.throws(() => orientPair(2, 2, 2))
})

test('행동 기여도 차이는 원래 정책 점수를 제외하고 두 후보에 같은 문맥을 사용한다', () => {
  const state = [2, 3]
  function adjust(scores, arms, context) {
    assert.deepEqual(scores, [0, 0])
    assert.equal(context, state)

    return arms.map(([x], i) => scores[i] + context[0] * x + context[1])
  }

  assert.equal(correctionGap(adjust, [1], [5], state), 8)
  assert.equal(correctionGap(adjust, [5], [1], state), -8)
})

test('DAE 단독과 합산에 쓰는 모델 순서와 학습 자료를 확인한다', () => {
  const heads = ['A', 'B', 'C', 'D'].map((digest, i) => ({
    digest, games: 1 + i % 2, archive: String(i % 2), residual: i >= 2, seed: 42,
  }))
  const [a, b, c, d] = heads
  checkHeads(heads)
  assert.throws(() => checkHeads([b, a, d, c]))
  assert.throws(() => checkHeads([c, b, a, d]))
  assert.throws(() => checkHeads([a, b, { ...c, archive: 'wrong' }, d]))
})
