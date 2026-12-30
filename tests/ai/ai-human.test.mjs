import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decks } from '../../src/catalog/decks/index.ts'
import { chooseDefaultAction, decisionBudget } from '../../src/game/ai/gameplay.ts'
import { decisionOwner } from '../../src/game/ai/search.ts'
import { createBattle } from '../../src/game/battle/index.ts'
import { catalogHash, humanRecorder } from '../../src/storage/battle/human.ts'
import { combineResolutions, resolveBattleAction, resolveMulligan } from '../../src/ui/battle/playback/battleResolution.ts'
import { isHumanBattle, storeHumanBattle } from '../../scripts/development/humanBattles.node.ts'
import { extractHumanBattles, replayHumanBattle } from '../../scripts/ai-training/human.ts'
import { splitForSeed } from '../../scripts/ai-training/extract.ts'
import { simulateMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { saveMatch } from '../../scripts/ai-simulation/results/logs.ts'
import { decisionStats, recordDecisions } from '../../scripts/ai-training/policy/decisions.ts'
import { belongsToPlayer, playerDecisions } from '../../scripts/ai-training/pretraining/human.mjs'

function initial(seed = 44, startingPlayer = 0) {
  const empire = decks.find(deck => deck.id === 'deck-empire')
  const enemy = decks.find(deck => deck.id === 'npc-empire')
  const state = createBattle([empire, enemy], { seed, startingPlayer, deferOpponentChoices: true })

  state.players[1].health = startingPlayer === 1 ? 2 : 1
  state.players[1].deck = []
  state.players[1].hand = []
  state.players[0].maxMana = 1

  return state
}

async function play(seed, startingPlayer = 0) {
  const state = initial(seed, startingPlayer)
  const commit = humanRecorder(state, { mode: 'standard' }, 'hard')
  let start = resolveMulligan(state, { type: 'mulligan', replace: [state.players[0].hand[0].instanceId] })
  assert.equal(await commit(start.inputs, start.next), undefined)
  assert.deepEqual(start.inputs.map(s => s.owner), [0, 1])
  if (startingPlayer === 1) {
    start = resolveBattleAction(start.next, 1, { type: 'end-turn' })
    assert.equal(await commit(start.inputs, start.next), undefined)
  }

  // Preparing the power twice must only record the confirmed activation.
  resolveBattleAction(start.next, 0, { type: 'hero-power' })
  const power = resolveBattleAction(start.next, 0, { type: 'hero-power' })
  const placed = combineResolutions(power, resolveBattleAction(power.next, 0, { type: 'place-summon', slot: 2 }))
  assert.equal(await commit(placed.inputs, placed.next), undefined)
  const end = resolveBattleAction(placed.next, 0, { type: 'end-turn' })
  assert.equal(end.next.result.winner, 0)
  const record = await commit(end.inputs, end.next)
  assert.equal(await commit(end.inputs, end.next), undefined)

  return JSON.parse(JSON.stringify(record))
}

test('실전 입력은 양쪽 멀리건과 확정한 영웅 능력·배치를 보존하고 사람의 선택만 추출한다', async () => {
  const record = await play()
  assert.ok(isHumanBattle(record))
  assert.deepEqual(record.inputs.map(s => s.action.type), ['mulligan', 'mulligan', 'hero-power', 'place-summon', 'end-turn'])
  const { batch } = await replayHumanBattle(record, await catalogHash())
  assert.ok(batch.labels.length >= 2)
  assert.ok(batch.labels.every(row => row[4] === 0 && row[0] > 1))
  assert.ok(batch.labels.some(row => row[3] === 4 && row[1] === 2))
})

test('새 사전학습에는 사용자 선택만 남기고 상대 명령은 상태 복원에만 쓴다', async () => {
  for (const starter of [0, 1]) {
    const record = await play(44 + starter, starter)
    const rows = await playerDecisions(record, (_state, owner) => owner)
    assert.ok(rows.length >= 2)
    assert.ok(rows.every(r => r.packet === record.player && !('target' in r) && !('winner' in r)))
    const { batch } = await replayHumanBattle(record, await catalogHash())
    assert.deepEqual(rows.map(r => [r.count, r.selected]), batch.labels.map(l => l.slice(0, 2)))
  }
  const otherTurn = { phase: 'playing', active: 0, pendingChoice: { owner: 1 } }
  assert.equal(belongsToPlayer(1, otherTurn, 1), true)
  assert.equal(belongsToPlayer(0, otherTurn, 1), false)
  assert.equal(belongsToPlayer(1, otherTurn, 0), false)
})

test('실전 기록은 학습 시드를 유지하고 검증·시험의 실제 선후공을 균등하게 고정한다', async t => {
  const source = mkdtempSync(join(tmpdir(), 'magia-human-splits-'))
  const output = join(source, 'output')
  t.after(() => rmSync(source, { recursive: true, force: true }))
  const read = (run, split) => readFileSync(join(run.directory, split + '.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  const seeds = (run, split) => read(run, split).map(row => row.seed).sort((a, b) => a - b)

  for (const seed of [44, 45, 48, 49, 58, 59]) storeHumanBattle(source, await play(seed, seed % 2))
  const first = await extractHumanBattles(source, output)
  assert.deepEqual(first.manifest.starts, {
    train: { first: 1, second: 1 }, validation: { first: 1, second: 1 }, test: { first: 1, second: 1 },
  })
  assert.deepEqual(seeds(first, 'train'), [44, 45])
  const again = await extractHumanBattles(source, output)
  for (const split of ['train', 'validation', 'test']) {
    assert.deepEqual(read(again, split), read(first, split))
    assert.deepEqual(readFileSync(join(again.directory, split + '.bin')), readFileSync(join(first.directory, split + '.bin')))
  }

  // Earlier seeds and forced initiative must not move previously classified matches.
  for (const seed of [18, 28, 38, 68]) storeHumanBattle(source, await play(seed, seed === 18 || seed === 38 ? 1 : 0))
  const extended = await extractHumanBattles(source, output)
  assert.deepEqual(seeds(extended, 'train'), [44, 45])
  for (const split of ['validation', 'test']) {
    assert.deepEqual(extended.manifest.starts[split], { first: 2, second: 2 })
    assert.ok(seeds(first, split).every(seed => seeds(extended, split).includes(seed)))
  }
  storeHumanBattle(source, await play(48, 1))
  const repeated = await extractHumanBattles(source, output)
  const original = seeds(first, 'validation').includes(48) ? 'validation' : 'test'
  assert.equal(seeds(repeated, original).filter(seed => seed === 48).length, 2)
  assert.equal(repeated.manifest.games, 11)

  writeFileSync(join(output, 'human-holdouts.json'), JSON.stringify([[44, 'test']]))
  await assert.rejects(extractHumanBattles(source, output), /Invalid human holdout seed/)
})

test('E12 혼합 수집은 실제 플레이의 학습 선택만 변환하고 AI 라벨과 원본을 보존한다', async t => {
  const root = mkdtempSync(join(tmpdir(), 'magia-e12-human-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const teacher = mkdtempSync(join(root, 'teacher-'))
  const output = join(root, 'mixed')
  const read = (...path) => readFileSync(join(...path), 'utf8')
  storeHumanBattle(root, await play(44))
  storeHumanBattle(root, await play(48))
  writeFileSync(join(root, 'broken.json'), '{')
  const errors = t.mock.method(console, 'error', () => {})
  const { directory, manifest } = await extractHumanBattles(root, join(root, 'human'))
  assert.equal(errors.mock.callCount(), 1)
  assert.equal(manifest.splits.validation.games, 1)
  const original = readFileSync(join(directory, 'train.bin'))
  const deckIds = ['npc-empire', 'npc-principia-automata']
  const pair = deckIds.map(id => decks.find(deck => deck.id === id))
  const { match, actions } = simulateMatch(pair, { seed: 43, startingPlayer: 0, deckIds, matchId: 1 })
  saveMatch(teacher, match, actions)
  const train = decisionStats()
  recordDecisions(teacher, train, pair, match, actions)
  writeFileSync(join(teacher, 'schedule.json'), JSON.stringify({ pool: pair.map(deck => ({ deck })) }))
  writeFileSync(join(teacher, 'manifest.json'), JSON.stringify({ ...manifest, source: teacher, splits: { train } }))
  execFileSync(process.execPath, ['scripts/ai-training/policy/collectEntities.ts', output, teacher, directory,
    '--e12', '--immediate-losses'])

  assert.equal(JSON.parse(read(output, 'manifest.json')).human, join(output, 'human'))
  const derived = JSON.parse(read(output, 'human', 'manifest.json'))
  assert.deepEqual(derived.splits, { train: manifest.splits.train })
  assert.deepEqual(derived.skipped, manifest.skipped)
  assert.equal(read(output, 'human', 'train.jsonl'), read(directory, 'train.jsonl'))
  assert.equal(read(output, 'human.jsonl').trim().split('\n').length, manifest.splits.train.decisions)
  assert.equal(JSON.parse(read(output, 'policy', 'train.jsonl')).labels.length, train.decisions)
  assert.ok(JSON.parse(read(output, 'policy', 'train.jsonl')).immediateLosses)
  assert.deepEqual(readFileSync(join(directory, 'train.bin')), original)
  const transformed = readFileSync(join(output, 'human', 'train.bin'))
  for (let i = manifest.columns.indexOf('position'); i < original.length; i += manifest.columns.length) original[i] = 0
  assert.deepEqual(transformed, original)

  // The next shard can encounter fields in a different order. Keep the
  // existing indices even for columns that are absent from this shard.
  const prefix = mkdtempSync(join(root, 'schema-'))
  const schema = JSON.parse(read(output, 'manifest.json'))
  schema.observation.columns = ['test-reserved', schema.observation.columns.at(-1)]
  writeFileSync(join(prefix, 'manifest.json'), JSON.stringify(schema))
  const extra = join(root, 'extra')
  execFileSync(process.execPath, ['scripts/ai-training/policy/collectEntities.ts', extra, teacher, directory,
    '--e12', '--immediate-losses', '--schema-from=' + prefix])
  const columns = JSON.parse(read(extra, 'manifest.json')).observation.columns
  assert.deepEqual(columns.slice(0, 2), schema.observation.columns)
  assert.equal(new Set(columns).size, columns.length)
  assert.equal(columns.length, JSON.parse(read(output, 'manifest.json')).observation.columns.length + 1)
  assert.equal(read(output, 'policy', 'train.jsonl'), read(extra, 'policy', 'train.jsonl'))
})

test('상대 선공으로 완주한 대전에서 상대 수는 재현에만 쓰고 내 선택만 학습한다', async () => {
  const pair = ['deck-empire', 'hellfire-joshua'].map(id => decks.find(deck => deck.id === id))
  const start = createBattle(pair, { seed: 73, startingPlayer: 1, deferOpponentChoices: true })
  const commit = humanRecorder(start, { mode: 'standard' }, pair[1].difficulty)
  let resolution = resolveMulligan(start, { type: 'mulligan', replace: [] })
  let record = await commit(resolution.inputs, resolution.next)

  while (!record) {
    const state = resolution.next
    const owner = decisionOwner(state)
    const action = chooseDefaultAction(state, owner, undefined, decisionBudget('easy'))
    resolution = resolveBattleAction(state, owner, action)
    record = await commit(resolution.inputs, resolution.next)
  }

  assert.ok(record.inputs.some(row => row.owner === 1 && row.turn > 0))
  const { batch } = await replayHumanBattle(JSON.parse(JSON.stringify(record)), await catalogHash())
  assert.ok(batch.labels.length)
  assert.ok(batch.labels.every(row => record.inputs[row[3] - 1].owner === 0))
})

test('강제 승리와 미완료 대전은 저장하지 않고 재시작하면 앞선 입력을 섞지 않는다', async () => {
  const state = initial()
  const commit = humanRecorder(state, { mode: 'standard' })
  const start = resolveMulligan(state, { type: 'mulligan', replace: [] })
  assert.equal(await commit(start.inputs, start.next), undefined)
  const end = resolveBattleAction(start.next, 1, { type: 'surrender' })
  assert.equal(await commit(end.inputs, end.next), undefined)
  assert.equal((await play()).inputs.length, 5)
})

test('변경된 카드 데이터, 잘못된 행동 순서와 재현 불가능한 결과를 거부한다', async () => {
  const record = await play()
  const hash = await catalogHash()
  assert.equal((await replayHumanBattle(record, 'changed')).revalidated, true)
  await assert.rejects(replayHumanBattle({ ...record, battleRulesHash: '0'.repeat(64) }, hash), /Battle rules changed/)
  await assert.rejects(replayHumanBattle({ ...record, finalHash: '0'.repeat(64) }, hash), /Final state mismatch/)
  record.inputs[2].owner = 1
  await assert.rejects(replayHumanBattle(record, hash), /Unexpected owner/)
  assert.equal(isHumanBattle({ ...record, inputs: [] }), false)
  assert.equal(isHumanBattle({ ...record, version: 0 }), false)
})

test('같은 경기의 재전송과 손상 기록을 구분하고 검증된 경기만 기존 학습 형식으로 저장한다', async t => {
  const source = mkdtempSync(join(tmpdir(), 'magia-human-'))
  t.after(() => rmSync(source, { recursive: true, force: true }))
  const record = await play()
  const id = storeHumanBattle(source, record)
  assert.equal(storeHumanBattle(source, record), id)
  assert.equal(readdirSync(source).length, 1)
  writeFileSync(join(source, 'duplicate.json'), JSON.stringify(record))
  writeFileSync(join(source, 'invalid.json'), '{}')
  const errors = t.mock.method(console, 'error', () => {})
  const { directory, manifest } = await extractHumanBattles(source, join(source, 'output'))
  assert.equal(errors.mock.callCount(), 2)
  assert.equal(manifest.games, 1)
  assert.equal(manifest.skipped.length, 2)

  const split = splitForSeed(record.initial.seed)
  const labels = JSON.parse(readFileSync(join(directory, split + '.jsonl'), 'utf8'))
  assert.equal(labels.hash, record.finalHash)
  assert.equal(labels.labels.length, manifest.splits[split].decisions)
  assert.equal(readFileSync(join(directory, split + '.bin')).length, manifest.splits[split].candidates * manifest.columns.length)
})
