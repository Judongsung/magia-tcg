import assert from 'node:assert/strict'
import { mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { hash } from '../../scripts/ai-training/reinforcement/planGeneration.ts'
import { checkExtension, extendSchedule } from '../../scripts/ai-training/reinforcement/preference/balance/extension.ts'
import { plannedOrder, selectionReport } from '../../scripts/ai-training/reinforcement/preference/balance/plan.ts'
import { FILE, FORMAT, newDirectory, save } from '../../scripts/ai-training/reinforcement/preference/dataset/format.ts'
import { mergeArchives } from '../../scripts/ai-training/reinforcement/preference/dataset/merge.ts'
import { sources } from '../../scripts/ai-training/reinforcement/preference/selection.ts'

function archive(folder, entries, parent, rounds = 2) {
  newDirectory(folder)
  const schedule = save(folder, FILE.SCHEDULE, 'schedule')
  const policy = save(folder, FILE.POLICY, 'policy')
  const files = { [FILE.SCHEDULE]: schedule, [FILE.POLICY]: policy }
  for (const file of [FILE.INDEX, FILE.POSITIONS, FILE.OUTCOMES]) {
    files[file] = save(folder, file, entries.map(row => JSON.stringify(row)).join('\n') + '\n')
  }
  const path = join(folder, FILE.REPEATS)
  newDirectory(path)
  const collection = hash(JSON.stringify(entries))
  const identity = { dataset: collection, policy, rounds, pairs: 1 }
  save(path, FILE.CONFIG, JSON.stringify(identity))
  const checksums = Array.from({ length: rounds }, (_, i) => save(path, 'round-' + i + '.jsonl', entries[0].id + '\n'))
  const repeat = save(path, FILE.COMPLETE, JSON.stringify({ identity, checksums }))

  return save(folder, FILE.MANIFEST, JSON.stringify({ format: FORMAT, files, collection, count: entries.length,
    catalog: 'catalog', temperature: .5, repeat, selection: parent && { archive: parent } }))
}

test('수집 계획은 과거 표본과 검증용 대진을 제외하고 입력이 겹친 후보를 기록한다', t => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'magia-plan-'))
  t.after(() => dir.remove())
  const base = join(dir.path, 'base')
  const digest = archive(base, [{ id: 'old', seed: 10 }])
  const schedule = hash('schedule')
  const order = [1, 2, 3, 4].map(matchId => ({
    matchId, split: matchId === 2 ? 'validation' : 'train', fixture: { seed: 10 * matchId },
  }))
  const offer = matchId => ({ matchId, kind: 'attacker', step: 12, alternative: 2, strategy: 'a', probability: .15 })
  const plan = picks => {
    const path = 'plan-' + picks.join('-')
    const data = { archive: digest, schedule, blocks: ['block'], budget: 1, targets: { attacker: 1 },
      minProbability: .01, picks: picks.map(offer) }
    const checksum = save(dir.path, path, JSON.stringify(data))

    return { path: join(dir.path, path), checksum }
  }
  const load = file => plannedOrder(order, base, file, schedule, ['block'])
  for (const ids of [[1], [2], [3, 3], [5]]) assert.throws(() => load(plan(ids).path), /fixture/)
  const { path, checksum } = plan([3, 4])
  assert.deepEqual(load(path).items.map(i => i.spec.matchId), [3, 4])
  assert.deepEqual(selectionReport(path, checksum, [offer(4)], 2).collisions, [offer(3)])
  assert.throws(() => selectionReport(path, checksum, [offer(2)], 2))
  assert.throws(() => plannedOrder(order, base, path, schedule, ['changed']))
})

test('새 대진은 기존 경기 번호와 덱을 보존하고 검증 시드나 교체 덱의 재사용을 거부한다', () => {
  const deck = (id, cardId) => ({ id, cards: [{ cardId, count: 1 }] })
  const fixture = (seed, split = 'train') => ({ a: 0, b: 1, tier: 'small', seed, split })
  const previous = Buffer.from(JSON.stringify({ catalog: 'c', policy: 'p', temperature: .5,
    roster: [deck('a', 'a'), deck('b', 'b')], fixtures: [fixture(1, 'validation')], counts: { train: {} } }))
  const fresh = { catalog: 'c', policy: 'p', temperature: .5, roster: [deck('a', 'x'), deck('b', 'y')],
    fixtures: [fixture(2)], counts: { train: { small: 2 } } }
  const extend = changes => extendSchedule(previous, { ...fresh, ...changes }, new Set(['a', 'b']))
  const plan = extend({})
  assert.deepEqual(plan.roster.map(d => d.id), ['a', 'b', 'a-1', 'b-1'])
  assert.deepEqual(plan.fixtures[1], { ...fixture(2), a: 2, b: 3 })
  const [active] = sources(plan.fixtures, plan.extension.start)
  assert.equal(active.matchId, 3 + active.start)
  assert.throws(() => extend({ fixtures: [fixture(1)] }))
  assert.throws(() => extend({ fixtures: [fixture(3, 'test')] }))
  assert.throws(() => extend({ roster: [deck('a', 'x'), deck('b', 'a')] }), /Repeated variant/)
  assert.throws(() => extend({ policy: 'other' }))
  plan.fixtures[0].seed = 4
  assert.throws(() => checkExtension(previous, plan))
})

test('통합 보관본은 기존 검증 순서와 공통 재대전만 유지하고 중복이나 다른 원본을 거부한다', t => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'magia-merge-'))
  t.after(() => dir.remove())
  const at = name => join(dir.path, name)
  const item = { id: 'a', matchId: 1, seed: 1, split: 'train', kind: 'attacker' }
  const validation = { ...item, id: 'b', matchId: 3, seed: 2, split: 'validation' }
  const digest = archive(at('base'), [item, validation], undefined, 3)
  const addition = { ...item, id: 'c', matchId: 6, seed: 3, kind: 'multiple-choice' }
  archive(at('extra'), [addition], digest)
  const merged = mergeArchives(at('base'), at('extra'), at('merged'))
  assert.deepEqual(merged.kinds, { attacker: 2, 'multiple-choice': 1 })
  assert.deepEqual(readFileSync(at('merged/index.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)),
    [item, validation, addition])
  assert.equal(readFileSync(at('merged/repeat/round-1.jsonl'), 'utf8'), 'a\nc\n')
  assert.equal(JSON.parse(readFileSync(at('merged/repeat/config.json'))).rounds, 2)
  assert.equal(readFileSync(at('base/repeat/round-2.jsonl'), 'utf8'), 'a\n')
  for (const [i, changes] of [{ id: 'a' }, { seed: 2 }, { matchId: 3 }, { split: 'validation' }].entries()) {
    const bad = at('invalid-' + i)
    archive(bad, [{ ...addition, ...changes }], digest)
    assert.throws(() => mergeArchives(at('base'), bad, at('rejected')))
  }
  assert.throws(() => mergeArchives(at('merged'), at('extra'), at('rejected')), /Wrong base/)
})
