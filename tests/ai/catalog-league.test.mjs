import assert from 'node:assert/strict'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { catalogHash } from '../../src/storage/battle/human.ts'
import { replayMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { importBatchComparisons } from '../../scripts/ai-training/catalog/batchComparisons.ts'
import { checkPolicies, openCatalog, transaction } from '../../scripts/ai-training/catalog/database.ts'
import { importLeague } from '../../scripts/ai-training/catalog/league.ts'
import { policyRegistry } from '../../scripts/ai-training/catalog/policies.ts'
import { policies, search, stats } from '../../scripts/ai-training/catalog/search.ts'
import { indexSource } from '../../scripts/ai-training/catalog/selfplay.ts'
import { LEAGUE, writeArchive } from '../../scripts/ai-training/reinforcement/league/archive.ts'
import { groupIndices, policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { openSource } from '../../scripts/ai-training/reinforcement/preference/extraction/source.ts'
import { reservations } from '../../scripts/ai-training/reinforcement/league/schedule.ts'
import { play } from '../../scripts/ai-training/reinforcement/league/play.ts'
import { compare } from '../../scripts/ai-training/reinforcement/league/compare.ts'
import { hash } from '../../scripts/ai-training/reinforcement/planGeneration.ts'

const policy = hash('test model')
const players = [
  { id: 'base', weight: 1, policy, head: null },
  { id: 'alt', weight: 1, policy, head: hash('correction') },
  { id: 'beam', weight: 1, search: 'beam', previews: 128, weights: { FACE_DAMAGE: 1 }, settings: { WIDTH: 6 } },
]
const pool = {
  entries: players,
  get: id => ({ choose(state, owner) {
    if (!state.turn) return { type: 'mulligan', replace: [] }
    const moves = policyActions(state, owner).candidates.map(c => c.action)
    if (id === 'alt') return moves.find(m => m.type === 'summon') ?? moves[0]
    return moves.find(m => m.type === 'attack') ?? moves.find(m => m.type === 'end-turn') ?? moves[0]
  } }),
  teacher: { extract: (_state, _owner, moves) => ({ arms: moves.map((_, i) => [i]),
    shared: [7], scores: moves.map(() => 0), group: moves.map((_, i) => i) }) },
}

const roster = [0, 1].map(i => ({
  id: 'sample-' + i, strategyId: 'deck-empire', heroId: 'hero-pyeonggang', faction: 'empire',
  systemOpponent: true, openingHandSize: 2, cards: [{ cardId: 'emp-recruit', count: 10 }],
}))
const fixture = { a: 0, b: 1, seed: 1376960700, seats: ['beam', 'base'], tier: 'small', split: 'train' }
const plan = { roster, fixtures: [fixture], eligible: [2] }

async function sample(t, { rotate = true, smoke = false, change } = {}) {
  const root = mkdtempDisposableSync(join(tmpdir(), 'catalog-league-'))
  t.after(() => root.remove())
  const file = join(root.path, 'teacher')
  writeFileSync(file, 'test model')
  const config = { players: [{ id: 'base', policy: file }], teacher: 'base', temperature: .5 }
  const catalog = await catalogHash()
  const source = JSON.stringify({ ...plan, league: LEAGUE.VERSION, teacher: 'base', policy, players, catalog,
    temperature: .5, producer: hash('version'), smoke, rotate })
  const games = [play(pool, plan, 1, false), play(pool, plan, 2, true)]
  const offer = games[1].offers.find(o => games[1].actions[o.step - 1].owner === 1)
  const row = await compare(pool, plan, catalog, games[1], offer, rotate)
  change?.(row)
  writeArchive(root.path, { config, plan, catalog }, source, hash(source), reservations(), games, [offer], [row], false)

  return { folder: join(root.path, 'archive'), games, row }
}

function database(t) {
  const db = openCatalog(':memory:')
  t.after(() => db.close())

  return db
}

test('좌석은 선후공과 독립적이고 모든 원본 행동이 담당 정책을 한 번씩 참조한다', async t => {
  const { folder, games, row } = await sample(t)
  const db = database(t)
  const first = await importLeague(db, folder)
  assert.equal(first.games, 2)
  assert.ok((await importLeague(db, folder)).reused)
  assert.equal(policies(db).length, 3)
  assert.equal(db.prepare('SELECT count(*) n FROM policies WHERE model_hash=?').get(policy).n, 2)
  assert.equal(db.prepare('SELECT count(*) n FROM beam_parameters').get().n, 2)
  const all = db.prepare('SELECT * FROM action_policies ORDER BY match_id,step').all()
  assert.equal(all.length, games[0].actions.length + games[1].actions.length)
  assert.equal(all.filter(a => a.decision_id !== null).length, first.decisions)
  for (const a of all) {
    const game = games[a.source_match - 1]
    const action = game.actions[a.step - 1]
    assert.equal(a.seed, game.match.seed)
    assert.equal(a.actor, fixture.seats[action.owner])
    assert.equal(a.action, action.action.type)
    assert.equal(a.goes_first, Number(action.owner === game.match.startingPlayer))
  }
  const trials = db.prepare('SELECT * FROM trial_search ORDER BY round').all()
  assert.equal(trials.length, 3)
  for (const [round, trial] of trials.entries()) {
    const seats = round ? row.repeats[round - 1].seats : fixture.seats
    assert.equal(trial.source_case, row.info.id)
    assert.equal(trial.actor, 'base')
    assert.equal(trial.opponent_ai, 'beam')
    assert.equal(trial.proposer, 'alt')
    assert.equal(trial.follow_actor, seats[1])
    assert.equal(trial.follow_opponent, seats[0])
  }
  const f = { actor: 'base', 'opponent-ai': 'beam', proposer: 'alt', 'follow-actor': trials[1].follow_actor,
    'follow-opponent': trials[1].follow_opponent }
  assert.equal(search(db, f).length, 1)
  assert.equal(stats(db, f)[0].decisions, 1)
  const ids = { 'proposer-policy-id': String(trials[1].proposer_policy_id),
    'follow-actor-policy-id': String(trials[1].follow_actor_policy_id),
    'follow-opponent-policy-id': String(trials[1].follow_opponent_policy_id) }
  assert.equal(search(db, ids).length, 1)
  assert.equal(search(db, { ...ids, 'follow-opponent-policy-id': String(trials[2].follow_opponent_policy_id) }).length, 0)
  assert.throws(() => search(db, { 'proposer-policy-id': 'bad' }), /integer/)
  assert.equal(search(db, { ...f, 'follow-opponent': trials[2].follow_opponent }).length, 0)
  assert.equal(search(db, { ...f, actor: "' OR 1=1 --" }).length, 0)
  assert.equal(db.prepare('SELECT count(score) n FROM candidates').get().n, 0)
  assert.ok(db.prepare('SELECT count(*) n FROM decisions WHERE greedy IS NULL AND entropy IS NULL').get().n > 0)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  checkPolicies(db)
  db.exec('DELETE FROM repeat_seats WHERE round=1 AND seat=0')
  assert.throws(() => checkPolicies(db), /repeats/)
})

test('동일 국면의 정책 교체군과 고정군은 원본 사례 ID를 유지하고 재대전 결과를 분리한다', async t => {
  const db = database(t)
  const a = await sample(t)
  const b = await sample(t, { rotate: false })
  await importLeague(db, a.folder)
  await importLeague(db, b.folder)
  assert.equal(policies(db).length, 3)
  assert.equal(db.prepare('SELECT count(*) n FROM dataset_players').get().n, 6)
  assert.equal(db.prepare('SELECT count(*) n FROM league_proposals WHERE source_case=?').get(a.row.info.id).n, 2)
  assert.equal(search(db, { proposer: 'alt' }).length, 2)
  assert.equal(search(db, { 'follow-actor': 'base', 'follow-opponent': 'beam' }).length, 1)
  checkPolicies(db)
})

test('제안자·재대전 좌석·라벨 불일치와 파일 변조를 거부하고 부분 저장하지 않는다', async t => {
  const db = database(t)
  for (const [change, expected] of [
    [r => { r.info.proposer = 'other' }, /proposal/],
    [r => { r.repeats[0].seats = ['base', 'base'] }, /repeat seats/],
    [r => { r.info.weight = 9 }, assert.AssertionError],
  ]) {
    const { folder } = await sample(t, { change })
    await assert.rejects(importLeague(db, folder), expected)
    for (const table of ['datasets', 'policies', 'seats', 'decisions', 'trials']) {
      assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0)
    }
  }
  const { folder } = await sample(t, { smoke: true })
  await assert.rejects(importLeague(db, folder), /Smoke data/)
  await importLeague(db, folder, true)
  await assert.rejects(importLeague(db, (await sample(t)).folder), /separate catalogs/)
  const file = join(folder, 'labels.jsonl')
  writeFileSync(file, readFileSync(file, 'utf8') + '\n')
  await assert.rejects(importLeague(db, folder, true), /Checksum mismatch/)
})

test('정책 별칭과 배정 비중을 바꾸어도 같은 정책을 재사용하고 서로 다른 보정망과 빔 설정은 구분한다', t => {
  const db = database(t)
  const registry = policyRegistry(db)
  const dataset = db.prepare('INSERT INTO datasets(folder,schedule_hash,policy_hash,catalog_hash,temperature) VALUES (?,?,?,?,.5)')
  function register(id, entries) {
    dataset.run(id, id, policy, 'catalog')
    return registry.league(Number(id), entries, 'base', policy)
  }
  transaction(db, () => {
    register('1', players)
    register('2', [players[0], { ...players[1], id: 'other', weight: 3 }, { ...players[2], id: 'Beam2' }])
    register('3', [players[0], { ...players[1], head: hash('different') }, { ...players[2], settings: { WIDTH: 8 } }])
  })
  assert.equal(db.prepare('SELECT count(*) n FROM policies').get().n, 5)
  assert.equal(db.prepare('SELECT count(*) n FROM dataset_players').get().n, 9)
  assert.throws(() => transaction(db, () => register('4', [players[1]])), /Missing teacher/)
  assert.throws(() => transaction(db, () => register('4', [players[0], players[0]])), /Invalid player/)
})

test('단일 정책 묶음의 비교와 재대전을 원본 판단에 연결하고 잘못된 표의 등록을 취소한다', async t => {
  const { folder, games, row } = await sample(t, { rotate: false })
  const db = database(t)
  const root = join(folder, '..')
  const original = join(root, 'original')
  const dir = join(root, 'comparisons')
  mkdirSync(join(original, 'batch-0'), { recursive: true })
  mkdirSync(dir)
  const save = (p, item) => {
    const data = typeof item === 'string' ? item : JSON.stringify(item)
    writeFileSync(p, data)
    return hash(data)
  }
  const catalog = await catalogHash()
  const schedule = save(join(original, 'schedule.json'), { ...plan, catalog, phase: 'ppo-value', policy, temperature: .5 })
  const data = games.map(({ match, actions }) => {
    const decisions = []
    replayMatch(roster, match, actions, false, (state, entry) => {
      const { step, turn, owner, action } = entry
      const { candidates, sampled, selected } = policyActions(state, owner, action, true)
      if (candidates.length < 2) return
      const scores = candidates.map((_, i) => i === selected ? 0 : -1000)
      decisions.push({ step, turn, owner, selected, greedy: selected, scores, groups: groupIndices(candidates),
        sampled, entropy: 0, oldLogProbability: 0, outOfTurn: state.active !== owner })
    })
    return JSON.stringify({ match, actions, decisions })
  }).join('\n')
  const block = save(join(original, 'batch-0/matches.jsonl'), data)
  save(join(original, 'batch-0/complete.json'), { files: { 'matches.jsonl': block }, plan: schedule, offset: 0, count: 2 })
  indexSource(db, original, await openSource(original, { featureVersion: 1 }))
  const offer = { seed: row.info.seed, matchId: row.info.matchId, step: row.info.step, alternative: row.info.alternative,
    kind: row.index.kind, tags: row.index.tags }
  const label = { ...offer, split: 'train', owner: row.info.owner, initial_points: row.info.initial,
    repeat_points: row.info.repeats, weight: row.info.weight, direction: row.info.direction }
  const entry = { ...offer, evidence: row.position }
  const files = {
    'selection.json': save(join(dir, 'selection.json'), { schedule, catalog, policy, offers: [offer] }),
    'initial.json': save(join(dir, 'initial.json'), [{ ...entry, pairs: [{ original: { result: row.outcome.result },
      alternative: row.outcome.replay, points: row.outcome.points }] }]),
    'repeat.json': save(join(dir, 'repeat.json'), [{ ...entry, pairs: row.repeats.map(r => ({
      original: r.paths[0], alternative: r.paths[1], points: r.points })) }]),
    'index.jsonl': save(join(dir, 'index.jsonl'), label),
  }
  const manifest = { policy, catalog, original_schedule: schedule, files, initial: 1, informative: 1, additional_pairs: 2 }
  save(join(dir, 'manifest.json'), { ...manifest, valid: 9 })
  await assert.rejects(importBatchComparisons(db, root))
  assert.equal(db.prepare('SELECT count(*) n FROM trials').get().n, 0)
  save(join(dir, 'manifest.json'), { ...manifest, valid: Number(!!row.info.weight) })
  await importBatchComparisons(db, root)
  await importBatchComparisons(db, root)
  const trials = db.prepare('SELECT * FROM trial_search').all()
  assert.equal(trials.length, 3)
  assert.ok(trials.every(r => r.proposer === null && r.actor === policy && r.follow_opponent === policy))
  assert.equal(db.prepare('SELECT count(*) n FROM action_policies').get().n, games.reduce((n,g) => n + g.actions.length, 0))
})
