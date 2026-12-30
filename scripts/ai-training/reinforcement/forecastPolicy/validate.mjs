import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../../../src/game/battle/setup/setup.ts'
import { finishTurn } from '../../audit.ts'
import { policyActions } from '../../policy/actions.ts'
import { fingerprint } from '../preference/dataset/format.ts'
import { hash } from '../planGeneration.ts'
import { currentState, frozen } from './frozen.mjs'
import { BASE, VARIANTS, best, load, parity } from './policy.mjs'

const root = process.argv[2]
const read = file => JSON.parse(readFileSync(file))
const base = await frozen(root)
const policy = load(root, base)
const reference = join(root, 'results')
const validation = join(root, '../e27-a-552b816/validation')
const schedules = join(root, '../e23-reliability-a-552b816/private')
const original = read(join(root, 'inputs.json'))
for (const [path, digest] of Object.entries(original)) {
  if (path.startsWith('results/')) assert.equal(hash(readFileSync(join(root, path))), digest)
}
const lines = file => readFileSync(join(reference, file + '.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
const scores = new Map(lines('validation-scores').map(r => [r.source+r.id, r]))
const previous = new Map(lines('turns').filter(r => r.model === 'B' && r.kind === 'validation').map(r => [r.id, r]))
const agents = Object.fromEntries(VARIANTS.map(k => [k, policy.agent(k)]))
const anchors = new Map()
const observations = []
const plan = read(join(validation, 'results/plan.json'))
const jobs = read(join(validation, 'results/jobs.json')).jobs
const parityReport = parity(root, policy)

function verifyTactics() {
  const prior = read(join(reference, 'tactics.json'))
  const after = read(join(root, 'tactics.json'))
  assert.equal(after.cases.length, 198)
  const scores = Object.fromEntries(VARIANTS.map(k => [k, 0]))
  const flips = []
  for (const [i, { id, kind, passed }] of after.cases.entries()) {
    const original = prior.cases[i]
    assert.deepEqual([id, kind], [original.id, original.kind])
    for (const [name, result] of Object.entries(original.passed)) assert.equal(passed[name], result)
    assert.equal(passed[BASE], original.passed.B)
    for (const k of VARIANTS) scores[k] += Number(passed[k])
    if (VARIANTS.some(k => passed[k] !== passed[BASE]) || [39, 107].includes(i+1)) {
      flips.push({ index: i+1, kind, passed })
    }
  }

  return { scores, flips }
}

function resolve(state, agent, decks) {
  const { active } = state
  const { actions, won } = finishTurn(state, agent.choose, decks)
  for (const action of actions) state = applyBattleAction(state, decisionOwner(state), action)
  const status = !state.result ? 'ended' : state.result.winner === null ? 'draw' :
    won ? 'won' : actions.length === 1 ? 'immediate' : 'delayed'
  assert.equal(won, state.result?.winner === active)

  return { status, actions, finalHash: fingerprint(state) }
}

function check(point, state, decks) {
  const { owner, source, id } = point
  assert.equal(fingerprint(state), point.stateHash)
  assert.equal(owner, state.active)
  const { candidates, sampled } = policyActions(state, owner)
  assert.ok(!sampled && candidates.length === point.count)
  assert.equal(hash(JSON.stringify(candidates.map(c => c.action))), point.candidateHash)
  const referenceScores = scores.get(source+id).scores
  const pair = candidates.map((_, i) => i).sort((a, b) => referenceScores.A[b] - referenceScores.A[a]).slice(0, 2)
  const diagnostics = { pair }
  const start = performance.now()
  const raw = base.features(state, owner, candidates)
  const split = performance.now()
  const outputs = policy.scores(raw, currentState(state, owner), true, diagnostics)
  assert.deepEqual(outputs[BASE], referenceScores.B)
  const top = Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, best(v)]))
  const margins = Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, v[pair[0]]-v[pair[1]]]))
  const timing = { base: split-start, extra: diagnostics.end-split }
  const result = { id, source, seed: point.seed, seat: point.seat, family: point.family, top,
    pair, margins, timing, turnPrediction: diagnostics.turn }
  if (source === 'risk') {
    const prior = previous.get(id)
    result.turns = {}
    for (const key of VARIANTS) {
      const line = resolve(state, agents[key], decks)
      assert.deepEqual(line.actions[0], candidates[top[key]].action)
      if (key === BASE) {
        assert.equal(prior.status, line.status)
        assert.deepEqual(prior.trail.map(v => v.action), JSON.parse(JSON.stringify(line.actions)))
        assert.equal(prior.finalHash, line.finalHash)
      }
      result.turns[key] = line
    }
  }
  assert.equal(fingerprint(state), point.stateHash)
  observations.push(result)
}

const key = (batch, id) => batch + '-' + id
for (const row of lines('validation-input')) {
  const k = key(row.batch, row.matchId)
  if (!anchors.has(k)) anchors.set(k, [])
  anchors.get(k).push(row)
}
for (const job of jobs) {
  const path = join(schedules, job.batch, 'schedule.json')
  assert.equal(hash(readFileSync(path)), plan.groups.find(g => g.batch === job.batch).schedule)
  const schedule = read(path)
  const bytes = readFileSync(join(validation, 'private', job.key + '.jsonl.gz'))
  assert.equal(hash(bytes), job.sha256)
  for (const line of gunzipSync(bytes).toString().trim().split('\n')) {
    const [match, actions] = JSON.parse(line)
    const id = key(job.batch, match.matchId)
    const points = anchors.get(id)
    if (!points) continue
    const fixture = schedule.fixtures[Math.floor((match.matchId-1)/2)]
    const decks = [schedule.roster[fixture.a], schedule.roster[fixture.b]]
    assert.deepEqual([match.seed, match.deckIds], [fixture.seed, decks.map(d => d.id)])
    let state = createSimulationBattle(decks, match.seed, match.startingPlayer)
    let step = 1
    for (const point of points.sort((a, b) => a.step - b.step)) {
      while (step < point.step) {
        const entry = actions[step-1]
        assert.equal(entry.step, step++)
        state = applyBattleAction(state, entry.owner, entry.action)
      }
      check(point, state, decks)
    }
    anchors.delete(id)
  }
}
assert.equal(anchors.size, 0)
const normal = observations.filter(o => o.source === 'base')
const risk = observations.filter(o => o.source === 'risk')
assert.deepEqual([normal.length, risk.length, new Set(risk.map(r => r.seed)).size], [1027, 246, 69])
const summary = {}
for (const k of VARIANTS) {
  const endpoints = {}
  for (const r of risk) {
    const value = r.turns[k].status
    endpoints[value] = (endpoints[value] ?? 0) + 1
  }
  const changes = rows => rows.filter(o => o.top[BASE] !== o.top[k]).length
  summary[k] = { normalChanges: changes(normal), riskChanges: changes(risk), endpoints }
}
const tactics = verifyTactics()
writeFileSync(join(root, 'validation.json'), JSON.stringify({ summary, tactics, parityReport, observations }), { flag: 'wx' })
console.log({ summary, tactics, parityReport })
