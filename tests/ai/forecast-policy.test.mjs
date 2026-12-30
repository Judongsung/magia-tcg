import test from 'node:test'
import assert from 'node:assert/strict'
import { currentState, packet } from '../../scripts/ai-training/reinforcement/forecastPolicy/frozen.mjs'
import { adjust, best, encode } from '../../scripts/ai-training/reinforcement/forecastPolicy/policy.mjs'
import { scenario } from '../helpers/scenario.mjs'

test('현재 정보는 상대 패의 정체와 두 덱의 순서를 포함하지 않는다', () => {
  const s = scenario('emp-guard')
  const owner = s.active
  const other = s.players[1-owner]
  other.hand = [{ cardId: 'emp-guard', instanceId: s.nextInstanceId++ }]
  const state = currentState(s, owner)
  assert.equal(state.length, 56)
  other.hand[0].cardId = 'emp-recruit'
  for (const p of s.players) p.deck.reverse()
  assert.deepEqual(currentState(s, owner), state)
  other.health--
  assert.notDeepEqual(currentState(s, owner), state)
})

test('같은 행동 표현에는 후보의 순서와 무관하게 같은 시점별 확률을 계산한다', () => {
  const head = { weight: Array.from({ length: 32 }, () => Array(87).fill(0)), bias: Array(87).fill(0), epsilon: 1 }
  head.bias[72] = 900
  const x = Array(32).fill(.1)
  const y = Array(32).fill(.4)
  const output = [x, y, x].map(h => encode(h, head))
  assert.deepEqual(output[0], output[2])
  assert.ok(output[0].every(Number.isFinite))
  assert.equal(output[0][104], 1)
  assert.equal(output[0].at(-1), 1/3)
})

test('예측치가 다른 두 수를 구별하고, 예측을 가리면 동점 순서가 보존된다', () => {
  const weights = [Array(175).fill(0)]
  weights[0][88] = 1
  const model = { weights, bias: [0], out: [1], mean: Array(175).fill(1), inverse: Array(175).fill(2),
    forecast: true, clip: 4 }
  const rows = [Array(175).fill(1), Array(175).fill(1)]
  rows[1][88] = 2
  assert.equal(best(adjust(model, [0, 0], rows, false)), 0)
  assert.equal(best(adjust(model, [0, 0], rows)), 1)
  assert.deepEqual(adjust({ ...model, out: [0] }, [3, 2], rows), [3, 2])
  assert.throws(() => best([4, NaN]))
})

test('학습 묶음의 고정 폭 입력은 후보별 기존 점수와 32차원 표현만 담는다', () => {
  const data = packet({ scores: [-2, 1], hidden: [Array(32).fill(.25), Array(32).fill(.5)] })
  const raw = new Float32Array(Uint8Array.from(Buffer.from(data, 'base64')).buffer)
  assert.equal(raw.length, 66)
  assert.deepEqual([raw[0], raw[32], raw[33], raw[65]], [-2, .25, 1, .5])
})
