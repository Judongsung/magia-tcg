import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { batchSession, MODEL } from '../../scripts/ai-training/reinforcement/inference.ts'
import { checkBatchScores, needsCpuScore, sampleAction } from '../../scripts/ai-training/reinforcement/sampling.ts'
import { compactRecord, replayIndices } from '../../scripts/ai-training/reinforcement/replay.ts'

test('재현 표본은 세대별로 미리 정하고 같은 세대에서는 순서나 결과와 무관하게 재현된다', () => {
  assert.equal(replayIndices('off', 16, 128).size, 0)
  assert.equal(replayIndices('full', 16, 128).size, 128)
  assert.equal(replayIndices('1', 16, 128).size, 1)
  const selected = replayIndices('5', 16, 128)
  assert.equal(selected.size, 6)
  assert.deepEqual(selected, replayIndices('5', 16, 128))
  assert.notDeepEqual(selected, replayIndices('5', 17, 128))
  assert.ok([...selected].every(i => i >= 0 && i < 128))
  for (const mode of ['-1', '101', '1.5', 'some']) assert.throws(() => replayIndices(mode, 16, 128))
})

test('간소화된 로그는 인코더 입력만 생략하고 선택과 보상을 보존한다', () => {
  const choice = { owner: 1, selected: 0, step: 5, scores: [3, 2], oldLogProbability: -.2, reward: 1, terminal: true }
  const record = { decisions: [{ ...choice, rows: [1, 0], entities: { refs: [] } }], forced: 2, unknown: [] }
  assert.deepEqual(compactRecord(record), { decisions: [choice], forced: 2, unknown: [] })
  assert.deepEqual(record.decisions[0].rows, [1, 0])
})

function adapter(scoreSets = 1) {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
  const requests = []
  const replies = createInterface({ input: child.stdin })
  const write = value => child.stdout.write(JSON.stringify(value) + '\n')
  replies.on('line', line => {
    requests.push(JSON.parse(line))
    child.emit('request')
  })
  function close(code) {
    child.stdout.end()
    child.emit('close', code)
  }
  child.kill = () => close(1)
  child.stdin.on('finish', () => close(0))
  const session = batchSession(child, 2, scoreSets)
  write({ adapter: 'Test adapter' })

  return { child, requests, session, write }
}

const input = value => ({ rows: [value], entities: { refs: [[], []] } })

test('GPU 요청은 정책별로 묶고 응답 순서와 무관하게 각 경기로 돌려보낸다', async () => {
  const { child, requests, session, write } = adapter()
  const score = session.scorer(MODEL.CURRENT)
  const prior = session.scorer(MODEL.PRIOR)
  const results = Promise.all([score(input(1)), prior(input(2)), score(input(3)), prior(input(4)), score(input(5))])
  await once(child, 'request')
  assert.equal(requests.length, 2)
  assert.deepEqual(requests.map(r => r.model), [MODEL.CURRENT, MODEL.PRIOR])
  function reply({ id, batch }) {
    write({ id, scores: batch.map(r => [r.rows[0], 0]) })
  }
  reply(requests[1])
  reply(requests[0])
  await once(child, 'request')
  assert.equal(requests[2].batch.length, 1)
  reply(requests[2])
  assert.deepEqual(await results, [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0]])
  assert.deepEqual(await session.finish(), { adapter: 'Test adapter', decisions: 5, batches: 3, full: 2 })
  await assert.rejects(score(input(6)), /closed/)
})

test('두 보정망을 비교할 때 각 행동마다 기준 점수와 두 보정 점수를 모두 요구한다', async () => {
  for (const valid of [true, false]) {
    const { child, requests, session, write } = adapter(3)
    const score = session.scorer(MODEL.CURRENT)
    const waiting = score(input(1))
    await once(child, 'request')
    const row = valid ? [1, 2, 2, 3, 2, 1] : [1, 2]
    write({ id: requests[0].id, scores: [row] })
    if (valid) {
      assert.deepEqual(await waiting, row)
      await session.finish()
    } else {
      await assert.rejects(waiting, /Invalid DirectML reply/)
      await assert.rejects(session.finish(), /Invalid DirectML reply/)
    }
  }
})

test('GPU 응답 크기가 맞지 않거나 프로세스가 중단되면 대기 중인 요청도 모두 실패한다', async () => {
  for (const broken of [true, false]) {
    const { child, requests, session, write } = adapter()
    const score = session.scorer(MODEL.CURRENT)
    const results = Promise.allSettled(Array.from({ length: 7 }, (_, i) => score(input(i))))
    await once(child, 'request')
    if (broken) write({ id: requests[0].id, scores: [[1], [2]] })
    else child.emit('close', 1)
    assert.ok((await results).every(r => r.status === 'rejected'))
    await assert.rejects(session.finish(), /DirectML/)
  }
})

test('CPU 검산은 점수 반올림을 허용하되 난수를 쓰거나 선택 차이를 무시하지 않는다', () => {
  const rng = { randomState: 42 }
  const recorded = [1.000001, 0]
  assert.equal(checkBatchScores([1, 0], recorded, .5, rng, 2), recorded)
  for (const bad of [undefined, [], [1.2, 0], [NaN, 0]]) {
    assert.throws(() => checkBatchScores([1, 0], bad, .5, rng, 2))
  }
  assert.throws(() => checkBatchScores([0, 0], [0, 1e-6], .5, rng, 2), /decision mismatch/)
  assert.equal(rng.randomState, 42)
})

test('동점과 표집 경계만 CPU 재계산 대상이 되며 판정 자체는 난수를 소모하지 않는다', () => {
  const rng = { randomState: 42 }
  assert.equal(needsCpuScore([1, 0, 1], .5), true)
  assert.equal(needsCpuScore([1.00001, 1], .5), true)
  assert.equal(needsCpuScore([1, 0], .5, rng), false)
  const draw = { ...rng }
  sampleAction([0, 1], 1, draw)
  const u = draw.randomState / 2 ** 32
  const scores = [Math.log(u), Math.log(1 - u)]
  assert.equal(needsCpuScore(scores, 1), false)
  assert.equal(needsCpuScore(scores, 1, rng), true)
  assert.equal(rng.randomState, 42)
})
