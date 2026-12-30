import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { BATTLE_PHASE } from '../../../../src/constants/battle/rules.ts'
import { policyStrategy } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'
import { SCORE_TOLERANCE } from '../sampling.ts'
import { currentState, WIDTH } from './frozen.mjs'

export const BASE = 'base'
export const CONTROL = 'control'
export const FORECAST = 'forecast'
export const VARIANTS = [BASE, CONTROL, FORECAST]
const MODELS = [CONTROL, FORECAST]
const VERSION = 'e34-episode-policy-v1'
const CLASS_WIDTHS = [4, 4, 4, 3]
const BOARD = 72
const OUTPUTS = BOARD + CLASS_WIDTHS.reduce((a, b) => a + b)
const read = path => JSON.parse(readFileSync(path))

export function best(scores) {
  const peak = Math.max(...scores)
  assert.ok(Number.isFinite(peak))

  return scores.indexOf(peak)
}

// The episode predictor is frozen. Each candidate is assessed independently
// of which move was ultimately played and of any future observations.
export function encode(hidden, head) {
  const norm = Math.sqrt(hidden.reduce((s, v) => s + v*v, head.epsilon**2))
  const h = hidden.map(x => x/norm)
  const prediction = head.bias.slice()
  for (let i = 0; i < WIDTH; i++) {
    const row = head.weight[i]
    for (let j = 0; j < OUTPUTS; j++) prediction[j] += h[i] * row[j]
  }
  let start = BOARD
  for (const n of CLASS_WIDTHS) {
    const peak = Math.max(...prediction.slice(start, start+n))
    let sum = 0
    for (let j = start; j < start+n; j++) {
      prediction[j] = Math.exp(prediction[j]-peak)
      sum += prediction[j]
    }
    for (let j = start; j < start+n; j++) prediction[j] /= sum
    start += n
  }

  return [...h, ...prediction]
}

export function adjust(model, base, rows, enabled = model.forecast) {
  const { weights, bias, out, mean, inverse, clip } = model
  const size = mean.length - (enabled ? 0 : OUTPUTS)
  const x = new Float64Array(size)

  return rows.map((row, i) => {
    assert.equal(row.length, mean.length)
    for (let j = 0; j < size; j++) x[j] = Math.max(-clip, Math.min(clip, (row[j] - mean[j])*inverse[j]))
    let score = base[i]
    for (let j = 0; j < weights.length; j++) {
      const w = weights[j]
      let v = bias[j]
      for (let k = 0; k < size; k++) v += w[k] * x[k]
      score += Math.tanh(v) * out[j]
    }
    assert.ok(Number.isFinite(score))

    return score
  })
}

export function load(root, base) {
  const fit = join(root, 'fit')
  const hashes = read(join(fit, 'complete.json'))
  const trainSha = hash(readFileSync(join(root, 'train.json')))
  const inputs = hash(readFileSync(join(root, 'inputs.json')))
  const head = read(join(root, 'forecast.json'))
  const report = read(join(fit, 'report.json'))
  const networks = {}
  assert.ok(report.selected > 0)
  for (const name of MODELS) {
    const raw = readFileSync(join(fit, name + '.json'))
    assert.equal(hash(raw), hashes[name])
    const m = JSON.parse(raw)
    assert.deepEqual([m.version, m.trainSha, m.inputs, m.epoch, m.forecast],
      [VERSION, trainSha, inputs, report.selected, name === FORECAST])
    assert.ok(report.trace[report.selected].measurements[name].stable)
    networks[name] = m
  }
  function scores({ scores: original, hidden }, context, audit = false, diagnostics) {
    const rows = hidden.map(x => [...context, ...encode(x, head)])
    const result = { [BASE]: original }
    result[FORECAST] = adjust(networks[FORECAST], original, rows)
    if (diagnostics) diagnostics.end = performance.now()
    result[CONTROL] = adjust(networks[CONTROL], original, rows)
    if (audit) result.masked = adjust(networks[FORECAST], original, rows, false)
    if (diagnostics) {
      const start = context.length + WIDTH + BOARD + CLASS_WIDTHS[0]
      diagnostics.turn = diagnostics.pair.map(i => rows[i].slice(start, start + CLASS_WIDTHS[1]))
    }

    return result
  }

  function agent(name) {
    const score = (s, owner, candidates) => {
      const raw = base.features(s, owner, candidates)
      const frozen = name === BASE || s.phase !== BATTLE_PHASE.PLAYING || s.active !== owner
      const result = frozen ? raw.scores : scores(raw, currentState(s, owner))[name]

      return { scores: result }
    }

    return { score, choose: policyStrategy(base.model, score), hash: name === BASE ? base.sha : hashes[name] }
  }

  return { scores, agent, hashes, checkpoint: hash(readFileSync(join(fit, 'complete.json'))) }
}

export function parity(root, policy) {
  const path = join(root, 'fit/witnesses.json')
  assert.equal(hash(readFileSync(path)), policy.hashes.witnesses)
  const cases = read(path)
  const first = read(join(root, 'train/manifest.json')).results[0]
  const bytes = readFileSync(join(root, 'train', first.file))
  assert.equal(hash(bytes), first.sha)
  const rows = JSON.parse(gunzipSync(bytes)).flatMap(g => g.rows)
  let maxError = 0
  let compared = 0
  assert.ok(cases.length > 0 && rows.length >= cases.length)
  for (const [i, reference] of cases.entries()) {
    const row = rows[i]
    const bytes = Buffer.from(row.inputs, 'base64')
    const packet = new Float32Array(Uint8Array.from(bytes).buffer)
    const scores = [], hidden = []
    for (let j = 0; j < packet.length; j += WIDTH+1) {
      scores.push(packet[j])
      hidden.push(Array.from(packet.subarray(j+1, j+WIDTH+1)))
    }
    const current = policy.scores({ scores, hidden }, row.context)
    for (const name of MODELS) {
      assert.equal(current[name].length, reference[name].length)
      assert.equal(best(current[name]), best(reference[name]))
      for (let j = 0; j < scores.length; j++) {
        maxError = Math.max(maxError, Math.abs(current[name][j] - reference[name][j]))
        compared++
      }
    }
  }
  assert.ok(maxError < SCORE_TOLERANCE)

  return { decisions: cases.length, compared, maxError, checkpoint: policy.checkpoint }
}
