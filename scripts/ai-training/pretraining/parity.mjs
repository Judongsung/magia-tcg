import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compileDecision } from '../policy/strategy.ts'
import { SCORE_TOLERANCE, scoreError } from '../reinforcement/sampling.ts'

const model = JSON.parse(readFileSync(process.argv[2]))
const score = compileDecision(model)
const cases = JSON.parse(readFileSync(0, 'utf8'))
let candidates = 0
let maximum = 0
let ties = 0
assert.ok(cases.length > 0 && model.context.method === 'mean')
for (const { packet, expected } of cases) {
  const raw = new Int8Array(Buffer.from(packet.rows, 'base64'))
  const actual = score(raw, expected.map((_, i) => i), undefined, packet)
  const error = scoreError(actual, expected)
  assert.ok(Number.isFinite(error) && error < SCORE_TOLERANCE, 'E36 export score error: ' + error)
  const chosen = actual.indexOf(Math.max(...actual))
  const reference = expected.indexOf(Math.max(...expected))
  if (chosen !== reference) {
    assert.ok(expected[reference] - expected[chosen] < 2 * SCORE_TOLERANCE, 'Changed choice')
    ties++
  }
  maximum = Math.max(maximum, error)
  candidates += actual.length
}
console.log(JSON.stringify({ decisions: cases.length, candidates, maximum, ties }))
