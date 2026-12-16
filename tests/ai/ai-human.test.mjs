import test from 'node:test'
import assert from 'node:assert/strict'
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

function initial() {
  const empire = decks.find(deck => deck.id === 'deck-empire')
  const enemy = decks.find(deck => deck.id === 'npc-empire')
  const state = createBattle([empire, enemy], { seed: 44, startingPlayer: 0, deferOpponentChoices: true })

  state.players[1].health = 1
  state.players[1].deck = []
  state.players[1].hand = []
  state.players[0].maxMana = 1

  return state
}

async function play() {
  const state = initial()
  const commit = humanRecorder(state, { mode: 'standard' }, 'hard')
  const start = resolveMulligan(state, { type: 'mulligan', replace: [state.players[0].hand[0].instanceId] })
  assert.equal(await commit(start.inputs, start.next), undefined)
  assert.deepEqual(start.inputs.map(s => s.owner), [0, 1])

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
