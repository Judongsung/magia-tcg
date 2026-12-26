import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadHead, regionInputs } from '../../scripts/ai-training/reinforcement/e16/score.ts'

test('E16 덱은 남은 카드 종류만 집계하고 지속 효과는 같은 객체를 중복 계산하지 않는다', () => {
  const tokens = Array.from({ length: 6 }, (_, i) => new Float32Array(64).fill(i))
  const zones = Float32Array.from({ length: 7 * 64 }, (_, i) => Math.floor(i / 64))
  const data = { zones: [[0], [1]], state: [[2, [7, 1]], [3, [7, 2]]], edges: [[4, 5, 11], [5, 4, 11], [0, 1, 13]] }
  const inputs = () => regionInputs(data, tokens, zones, 7, new Set([11]))

  assert.deepEqual(inputs().map(x => x.length), [128, 64, 64, 256, 64, 128])
  assert.deepEqual(inputs().map(x => x[0]), [0, 2, 3, 3, 4.5, 0])
  data.edges = []
  data.state = []
  assert.ok([2, 4].every(i => inputs()[i].every(x => x === 0)))
})

test('E16 내보내기 형식은 원본 정책과 행렬 크기를 검사하고 보정값만 합산한다', t => {
  const directory = mkdtempSync(join(tmpdir(), 'e16-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'head.json')
  const layers = {}
  const widths = [128, 64, 64, 256, 64, 128]
  function layer(key, inputs, outputs, bias = true) {
    layers[key + '.weight'] = Array(inputs * outputs).fill(0)
    if (bias) layers[key + '.bias'] = Array(outputs).fill(0)
  }
  widths.forEach((width, i) => {
    layer('regions.' + i + '.0', width, 256)
    layer('regions.' + i + '.2', 256, 256)
  })
  layer('summary', 1536, 256)
  layer('state', 256, 256)
  layer('action', 128, 128)
  layer('core', 128, 256, false)
  layer('mid', 256, 128)
  layer('low', 128, 64)
  layer('end', 64, 1)
  for (const key of ['action', 'core', 'mid', 'low', 'end']) layers[key + '.weight'][0] = 1
  layers['state.bias'][0] = 2
  const save = () => writeFileSync(file, JSON.stringify({ format: 'e16-regions-v1', policy: 'base', layers }))
  save()
  const score = loadHead(file, 'base')
  const actions = [1, 4].map(n => new Float32Array(64).fill(n))
  const regions = widths.map(width => new Float32Array(width))
  assert.deepEqual(score({ actions, regions, context: new Float32Array(64), scores: [-1, 1] }), [2, 7])
  assert.throws(() => loadHead(file, 'other'), /base/)
  layers['end.weight'].pop()
  save()
  assert.throws(() => loadHead(file, 'base'), /vector/)
})
