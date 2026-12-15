import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { decks } from '../../src/catalog/decks/index.ts'
import { NONZERO_SEED } from '../../src/game/battle/random.ts'
import { FEATURE_NAMES } from '../../src/game/ai/learning/features.ts'
import { simulateMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { saveMatch, startLog } from '../../scripts/ai-simulation/results/logs.ts'
import { buildDataset } from '../../scripts/ai-training/dataset.ts'
import { outcomeValue, splitForSeed } from '../../scripts/ai-training/extract.ts'
import { decisionStats, recordDecisions } from '../../scripts/ai-training/policy/decisions.ts'
import { POLICY_COLUMNS } from '../../scripts/ai-training/policy/features.ts'
import { legalBattleActions } from '../../src/game/battle/actions.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { trajectorySchedule } from '../../scripts/ai-training/policy/trajectorySchedule.ts'

const pair = ['npc-empire', 'npc-principia-automata'].map(id => decks.find(deck => deck.id === id))
const deckIds = pair.map(deck => deck.id)
const seed = 44
const game = simulateMatch(pair, { seed, startingPlayer: 0, deckIds, matchId: 1 })

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'magia-training-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = startLog(pair, { target: deckIds[0], opponents: [deckIds[1]], first: 'target', seeds: [seed] }, root)

  return { directory, parent: join(root, 'out') }
}

test('같은 시드는 실행 단위와 무관하게 한 분할에만 포함하고 무승부는 양측에 0.5를 부여한다', () => {
  assert.equal(splitForSeed(0), splitForSeed(NONZERO_SEED))
  const folds = Array.from({ length: 10 }, (_, i) => splitForSeed(44 + i * 9973))
  assert.equal(folds.filter(fold => fold === 'train').length, 8)
  assert.equal(folds.filter(fold => fold === 'validation').length, 1)
  assert.equal(folds.filter(fold => fold === 'test').length, 1)
  assert.throws(() => splitForSeed(-1))
  assert.equal(outcomeValue(null, 0), 0.5)
  assert.equal(outcomeValue(null, 1), 0.5)
  assert.equal(outcomeValue(1, 0), 0)
  assert.equal(outcomeValue(1, 1), 1)
})

test('정책 궤적은 원본과 대조군 시드를 건너뛰고 훈련 및 검증 시드를 겹치지 않게 배정한다', t => {
  const { directory } = fixture(t)
  for (const seed of [44, 48, 49]) {
    const split = splitForSeed(seed)
    writeFileSync(join(directory, split + '.jsonl'), JSON.stringify({ seed, hash: split }))
  }
  const comparison = join(directory, 'comparison.json')
  writeFileSync(comparison, JSON.stringify({ schedule: [{ seeds: [44 + 9973] }] }))
  const { seeds, seen } = trajectorySchedule(directory, [comparison], 44, 3)
  assert.equal(seen.size, 3)
  assert.equal(seeds.length, 3)
  assert.equal(new Set(seeds.flat()).size, 9)
  assert.ok(seeds.flat().every(s => s > 44 + 9973))
  for (const pair of seeds) assert.deepEqual(pair.map(splitForSeed), ['train', 'train', 'validation'])
  assert.throws(() => trajectorySchedule(directory, [], 2 ** 32 - 1, 3), /Invalid training seed/)
})

test('동일 경기 중복을 제외하고 매 의사결정 직전 양측 시야를 묶어 경기 가중치의 합을 1로 유지한다', async t => {
  const { directory, parent } = fixture(t)
  assert.ok(game.match.result)
  saveMatch(directory, game.match, game.actions)
  const { output, report } = await buildDataset([directory, directory], parent)
  const rows = readFileSync(join(output, 'train.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  const expected = game.actions.filter(row => !['mulligan', 'place-summon', 'select-effect'].includes(row.action.type))

  assert.deepEqual(JSON.parse(readFileSync(join(output, 'manifest.json'), 'utf8')).columns, FEATURE_NAMES)
  assert.equal(report.games, 1)
  assert.equal(report.duplicates, 1)
  assert.equal(rows.length, 2 * expected.length)
  assert.ok(Math.abs(rows.reduce((sum, row) => sum + row.weight, 0) - 1) < 1e-10)
  for (const [index, row] of rows.entries()) {
    const entry = expected[Math.floor(index / 2)]
    assert.equal(row.turn, entry.turn)
    assert.equal(row.step, entry.step)
    assert.equal(row.owner, index % 2)
    assert.equal(row.label, outcomeValue(game.match.result.winner, row.owner))
    assert.equal(row.features.length, FEATURE_NAMES.length)
    assert.ok(row.features.every(Number.isFinite))
    assert.equal(row.features[FEATURE_NAMES.indexOf('own.active')], Number(entry.owner === row.owner))
  }
})

test('정책망의 실제 행동을 재생하고 해당 좌석에만 빔의 선택을 정답으로 기록한다', t => {
  const { directory } = fixture(t)
  const trial = { owner: 0, phase: 'dagger', variant: 'student', directPolicy: true, weights: {} }
  const student = (state, owner) => state.phase === 'mulligan'
    ? chooseDefaultAction(state, owner)
    : legalBattleActions(state, owner).find(a => a.type === 'end-turn') ?? chooseDefaultAction(state, owner)
  const match = simulateMatch(pair, { seed, startingPlayer: 0, deckIds, matchId: 1, trial },
    undefined, undefined, undefined, student)
  assert.ok(match.match.result)
  const direct = decisionStats()
  const teacher = decisionStats()
  recordDecisions(directory, direct, pair, match.match, match.actions)
  recordDecisions(directory, teacher, pair, match.match, match.actions, trial.owner)
  const [played, taught] = readFileSync(join(directory, 'train.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  assert.equal(played.hash, taught.hash)
  assert.ok(teacher.disagreed > 0)
  const decisions = played.labels.filter(row => row[4] === trial.owner)
  assert.equal(decisions.length, taught.labels.length)
  assert.equal(decisions.filter((row, i) => row[1] !== taught.labels[i][1]).length, teacher.disagreed)
  const omitTarget = ([n, , ...rest]) => [n, ...rest]
  assert.deepEqual(decisions.map(omitTarget), taught.labels.map(omitTarget))
  assert.equal(readFileSync(join(directory, 'train.bin')).length, (direct.candidates + teacher.candidates) * POLICY_COLUMNS.length)
})

test('최종 해시가 다른 경기는 데이터로 쓰지 않고 실패한 원장과 경기 번호를 기록한다', async t => {
  const { directory, parent } = fixture(t)
  saveMatch(directory, { ...game.match, stateHash: 'invalid' }, game.actions)
  await assert.rejects(buildDataset([directory], parent), /1 rejected/)

  const output = join(parent, readdirSync(parent)[0])
  assert.deepEqual(readdirSync(output), ['rejected.jsonl'])
  const failure = JSON.parse(readFileSync(join(output, 'rejected.jsonl'), 'utf8'))
  assert.equal(failure.directory, directory)
  assert.equal(failure.matchId, 1)
  assert.match(failure.reason, /Final state differs/)
})

test('도중에 끊어진 행동 원장은 완료된 데이터셋으로 게시하지 않는다', async t => {
  const { directory, parent } = fixture(t)
  saveMatch(directory, game.match, game.actions.slice(0, -1))
  await assert.rejects(buildDataset([directory], parent), /Incomplete action block for match 1/)
  assert.equal(existsSync(join(parent, readdirSync(parent)[0], 'manifest.json')), false)
})
