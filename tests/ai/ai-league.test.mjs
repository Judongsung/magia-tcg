import assert from 'node:assert/strict'
import { mkdtempDisposableSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { composition } from '../../scripts/ai-training/diversity/pool.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { hash } from '../../scripts/ai-training/reinforcement/planGeneration.ts'
import { compare, vote } from '../../scripts/ai-training/reinforcement/league/compare.ts'
import { freezeHistory } from '../../scripts/ai-training/reinforcement/league/history.ts'
import { followSeats, play } from '../../scripts/ai-training/reinforcement/league/play.ts'
import { readPool, seatPlan } from '../../scripts/ai-training/reinforcement/league/pool.ts'
import { balance, CELLS, family, reservations, reserveNext, schedule } from '../../scripts/ai-training/reinforcement/league/schedule.ts'
import { commit, workers } from '../../scripts/ai-training/reinforcement/league/tasks.ts'
import { restorePosition } from '../../scripts/ai-training/reinforcement/preference/dataset/position.ts'

const config = readPool('scripts/ai-training/reinforcement/league/pool.json')

test('모델을 좌석 단위로 배분하고 재대전 두 쌍은 서로 다른 조합으로 고정한다', () => {
  const seats = seatPlan(config.players, 50, 33)
  assert.deepEqual(seats, seatPlan(config.players, 50, 33))
  for (const p of config.players) assert.equal(seats.flat().filter(x => x === p.id).length, p.weight)
  const assignments = followSeats(config.players, seats[0], 43, 7, 2)
  assert.deepEqual(assignments[0], seats[0])
  assert.equal(new Set(assignments.map(x => x.join('/'))).size, 3)
  assert.deepEqual(assignments, followSeats(config.players, seats[0], 43, 7, 2))
  const solo = config.players.slice(0, 1)
  assert.deepEqual(followSeats(solo, ['E12-C', 'E12-C'], 15, 1, 2), Array(3).fill(['E12-C', 'E12-C']))
})

test('새 대진은 이전 누적 시드와 덱 구성을 제외하고 16계열의 노출 수를 맞춘다', () => {
  const first = schedule(config, 32, 62032, reservations())
  const reserved = reserveNext(reservations(), first, [], false)
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'league-'))
  try {
    const file = join(tmp.path, 'reserved.json')
    commit(file, JSON.stringify(reserved))
    const after = schedule(config, 32, 62032, reservations(file))
    for (const f of after.fixtures) assert.ok(!reserved.seedHashes.includes(hash(String(f.seed))))
    for (const d of after.roster) assert.ok(!reserved.compositionHashes.includes(hash(composition(d))))
    const counts = after.roster.map(family)
    assert.equal(new Set(counts).size, 16)
    for (const name of counts) assert.equal(counts.filter(x => x === name).length, 2)
    assert.equal(new Set(after.eligible.map(i => Math.ceil(i / 2))).size, after.eligible.length)
    assert.throws(() => commit(file, 'changed'), /differs/)
  } finally {
    tmp.remove()
  }
})

test('96구간 배정은 중복 시드를 재배치하고 이전 수집량이 적은 구간을 우선한다', () => {
  const [a, b, c] = CELLS
  const prior = reservations().counts
  prior[c] = 3
  const options = [{ seed: 1, cell: a }, { seed: 1, cell: b }, { seed: 2, cell: a }, { seed: 3, cell: c }]
  const actual = balance(options, 2, prior, 123)
  assert.equal(CELLS.length, 96)
  assert.deepEqual(new Set(actual.map(x => x.seed)), new Set([1, 2]))
  assert.deepEqual(new Set(actual.map(x => x.cell)), new Set([a, b]))
})

test('부족한 구간은 한 묶음에서도 여러 번 채우고 대안이 없는 구간의 몫을 재배분한다', () => {
  const [a, b, c] = CELLS
  const prior = { ...reservations().counts, [b]: 30, [c]: 30 }
  const offers = [a, a, a, a, b, b, b, c, c, c].map((cell, i) => ({ cell, seed: i + 1 }))
  const picks = balance(offers, 8, prior, 31)
  assert.equal(new Set(picks.map(p => p.seed)).size, 8)
  assert.deepEqual([a, b, c].map(cell => picks.filter(p => p.cell === cell).length), [4, 2, 2])
})

test('두 재대전의 부호로만 가중치를 계산한다', () => {
  for (const [points, expected] of [[[], 0], [[1, 1], 1], [[-1, -.5], -1], [[0, -1], -.5],
    [[.5, 0], .5], [[1, -.5], 0], [[0, 0], 0]]) assert.equal(vote(points), expected)
  assert.throws(() => vote([1]))
})

test('교사의 특징과 행동을 만든 정책을 분리하고 선택한 시점의 전체 후보를 복원한다', async () => {
  const plan = schedule(config, 16, 119, reservations())
  const fixture = plan.fixtures[0]
  fixture.seats = ['play', 'play']
  const entries = [{ id: 'play', weight: 1 }, { id: 'pass', weight: 1 }]
  const pool = {
    entries, temperature: .5,
    get: id => ({ choose: (state, owner) => {
      if (!state.turn) return { type: 'mulligan', replace: [] }
      const moves = policyActions(state, owner).candidates.map(c => c.action)
      const pass = a => a.type === 'end-turn'

      return moves.find(a => pass(a) === (id === 'pass')) ?? moves[0]
    } }),
    teacher: { extract: (_state, _owner, moves) => ({ arms: moves.map((_, i) => [i]),
      shared: [7], scores: moves.map(() => 0), group: moves.map((_, i) => i) }) },
  }
  const game = play(pool, plan, 1, true)
  const unobserved = play(pool, plan, 1, false)
  assert.deepEqual(game.actions, unobserved.actions)
  assert.equal(game.match.stateHash, unobserved.match.stateHash)
  assert.ok(game.offers.some(o => game.actions[o.step - 2].turn === game.actions[o.step - 1].turn))
  assert.equal(new Set(game.offers.map(o => o.cell)).size, game.offers.length)
  const offer = game.offers[0]
  assert.equal(offer.proposer, 'pass')
  const result = await compare(pool, plan, 'catalog', game, offer, true)
  const { candidates, index } = restorePosition(result.position, new Map(plan.roster.map(d => [d.id, d])), 'catalog')
  assert.deepEqual(index, result.index)
  assert.deepEqual(result.position.actions[offer.original], game.actions[offer.step - 1].action)
  assert.equal(result.position.actions[offer.alternative].type, 'end-turn')
  assert.equal(candidates.length, result.position.actions.length)
  assert.equal(result.repeats.length, result.outcome.points ? 2 : 0)
  assert.equal(result.outcome.check, true)
  const fixed = await compare(pool, plan, 'catalog', game, offer, false, false)
  assert.equal(fixed.outcome.check, false)
  assert.deepEqual(fixed.outcome.replay, result.outcome.replay)
  for (const r of fixed.repeats) assert.deepEqual(r.seats, fixture.seats)
  const changed = structuredClone(game)
  changed.actions[offer.step].owner ^= 1
  await assert.rejects(compare(pool, plan, 'catalog', changed, offer, true), assert.AssertionError)
})

test('B의 마지막 완료 묶음까지 제외하고 진행 중인 이력은 실험용으로만 허용한다', () => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'league-'))
  const save = (file, obj) => writeFileSync(join(tmp.path, file), JSON.stringify(obj))
  try {
    for (const dir of ['inputs', 'batches/001/original', 'batches/001/comparisons']) mkdirSync(join(tmp.path, dir), { recursive: true })
    save('inputs/base-exclusions.json', { seedHashes: [hash('1')], compositionHashes: [hash('x')], caseIds: [] })
    const archive = { sha256: hash('1') }
    const entry = { batch: '001', games: 2, seeds: 1, initial: 1, archive }
    const source = { finished: false, totals: { games: 2, initial: 1 }, batches: [entry] }
    const name = 'e19-b-continuation-index.json'
    save(name, source)
    save('batches/001/archive.receipt.json', archive)
    save('batches/001/original/reserved.json', { seeds: [142], compositions: ['a', 'b'] })
    save('batches/001/comparisons/selection.json', { offers: [{ seed: 142, matchId: 2, step: 4, cell: CELLS[3] }] })
    const path = join(tmp.path, 'new.json')
    assert.throws(() => freezeHistory(tmp.path, path, false), /still running/)
    freezeHistory(tmp.path, path, true)
    const blocked = reservations(path)
    assert.ok(blocked.smoke && blocked.seeds.has(hash('142')) && blocked.decks.has(hash('b')))
    assert.ok(blocked.cases.has('142/2/4'))
    assert.equal(blocked.counts[CELLS[3]], 1)
    save(name, { ...source, finished: true, batches: [entry, entry] })
    assert.throws(() => freezeHistory(tmp.path, path, false), /Repeated/)
    assert.equal(JSON.parse(readFileSync(path)).smoke, true)
    save(name, { ...source, finished: true })
    save('batches/001/comparisons/selection.json', { offers: [{ seed: 142, matchId: 2, step: 0, cell: CELLS[3] }] })
    assert.throws(() => freezeHistory(tmp.path, path, false), /match or step/)
    save('inputs/base-exclusions.json', JSON.parse(readFileSync(path)))
    assert.throws(() => freezeHistory(tmp.path, path, false), /smoke-test/)
    save('other.json', { ...JSON.parse(readFileSync(path)), priorCellCounts: { unknown: 1 } })
    assert.throws(() => reservations(join(tmp.path, 'other.json')), /balance cells/)
    assert.throws(() => reservations(''), /Missing exclusion path/)
  } finally {
    tmp.remove()
  }
})

test('알 수 없는 빔 가중치와 중복 모델 이름을 거부한다', () => {
  const tmp = mkdtempDisposableSync(join(tmpdir(), 'league-'))
  try {
    const file = join(tmp.path, 'pool.json')
    const check = player => {
      writeFileSync(file, JSON.stringify({ ...config, players: [...config.players, player] }))
      assert.throws(() => readPool(file))
    }
    check({ id: 'beam', weight: 1, beam: {} })
    check({ id: 'test', weight: 2, beam: { bogus: 1 } })
    check({ id: 'test', weight: 2, policy: 'input', beam: {} })
    check({ id: 'test', weight: 65536, beam: {} })
  } finally {
    tmp.remove()
  }
})

test('병렬 작업자 모델 로드 실패 시 파일 경로와 본래 오류를 유지한다', async () => {
  const config = { teacher: 'missing', players: [{ id: 'missing', weight: 1, policy: 'no-such-policy.json' }] }
  const run = { config, players: [] }
  await assert.rejects(workers(run, 2, undefined, '', send => send([{ matchId: 1, collect: false }])), /no-such-policy.json/)
})
