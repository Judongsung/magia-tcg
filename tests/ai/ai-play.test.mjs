import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { decide, legalCommands } from '../../scripts/ai-play/actions.ts'
import { playSession } from '../../scripts/ai-play/session.ts'
import { inspect, pile, visibleRows } from '../../scripts/ai-play/view.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

test('CLI는 비공개 하수인, 상대 패, 덱 순서, 난수와 내부 번호를 노출하지 않는다', () => {
  const state = scenario('cult-fanatic')
  const hidden = addUnit(state, 1, 'emp-nagne')
  hidden.concealedCost = 2
  const view = () => [visibleRows(state), inspect(state, 'E1'), pile(state, 'deck'), legalCommands(state)]
  const before = view()
  state.players[1].hand[0].cardId = 'cult-false-god'
  state.players.forEach(player => player.deck.reverse())
  state.randomState++
  hidden.cardId = 'emp-recruit'
  hidden.health = 999
  hidden.instanceId = 123456

  assert.equal(inspect(state, 'E1'), 'unknown')
  assert.deepEqual(view(), before)
  assert.doesNotMatch(JSON.stringify(before), /[가-힣]|randomState|instanceId|seed/)
  assert.match(inspect(state, 'H1'), /cult-fanatic/)
  assert.doesNotMatch(inspect(state, 'H1'), /[가-힣]|artUrl/)
})

test('CLI는 패의 복수 선택 조합을 자르지 않고 완료 전 취소와 중복 검사를 지원한다', () => {
  const state = scenario('cult-false-god')
  const player = state.players[0]
  for (let i = 0; i < 8; i++) player.hand.push({ cardId: 'cult-fanatic', instanceId: state.nextInstanceId++ })
  const { draft } = decide(state, 'play H1 4')
  assert.match(legalCommands(state, draft), /0\.\.8.*H9/)
  assert.throws(() => decide(state, 'choose H2 H2', draft))
  assert.throws(() => decide(state, 'end', draft))
  assert.equal(decide(state, 'cancel', draft).draft, null)
  const none = decide(state, 'choose done', draft).action
  assert.equal(applyBattleAction(state, 0, none).players[0].hand.length, 8)
  const selected = decide(state, 'choose h9 h2 h5', draft).action
  const next = applyBattleAction(state, 0, selected)
  assert.deepEqual(next.players[0].hand, [2, 3, 5, 6, 7].map(i => player.hand[i]))
  assert.equal(next.players[0].board[3].cardId, 'cult-false-god')
  assert.equal(player.hand.length, 9)
})

test('CLI는 무덤에서 고른 사본과 상대 공격 대상, 소환 위치를 실제 인스턴스에 연결한다', () => {
  const state = scenario('cult-staged-resurrection')
  const grave = state.players[0].graveyard
  for (let i = 0; i < 10; i++) grave.push({ cardId: 'cult-fanatic', instanceId: state.nextInstanceId++ })
  const { draft } = decide(state, 'play H1')
  const chosen = decide(state, 'choose G10 G6 G1', draft).action
  const next = applyBattleAction(state, 0, chosen)
  assert.deepEqual(next.players[0].hand.map(c => c.instanceId), [0, 5, 9].map(i => grave[i].instanceId))

  const board = scenario('seria-funeral-cocoon')
  const attacker = addUnit(board, 0, 'emp-nagne')
  const defender = addUnit(board, 1, 'emp-recruit')
  assert.deepEqual(decide(board, 'attack 1 1').action, { type: 'attack', attackerId: attacker.instanceId, target: defender.instanceId })
  assert.throws(() => decide(board, 'attack 1 2'))
  const summon = applyBattleAction(board, 0, decide(board, 'play h1 4').action)
  assert.match(legalCommands(summon), /Place seria-silk-token/)
  assert.equal(applyBattleAction(summon, 0, decide(summon, 'place 6').action).players[0].board[5].cardId, 'seria-silk-token')
})

test('CLI 재개와 종료 기록 재생 및 별도 학습 자료 추출', async t => {
  t.mock.method(crypto, 'getRandomValues', array => array.fill(44))
  const root = mkdtempSync(join(tmpdir(), 'magia-play-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const run = playSession(root)
  const start = await run('start deck-empire hellfire-abraham')
  assert.equal(await playSession(root)('resume'), start)
  await assert.rejects(run('start deck-empire hellfire-abraham'), /in progress/)
  await assert.rejects(run('end'), /Illegal/)
  const turn = await run('mulligan')
  const resumed = playSession(root)
  assert.equal(await resumed('resume'), turn)
  assert.deepEqual(readdirSync(root), ['active.json'])
  for (let i = 0; i < BATTLE_RULES.TURN_LIMIT; i++) {
    const result = await resumed('end')
    if (/^(Loss|Win|Draw)/.test(result)) break
  }
  const files = readdirSync(join(root, 'records'))
  assert.equal(files.length, 1)
  const record = JSON.parse(readFileSync(join(root, 'records', files[0])))
  assert.equal(record.source, 'llm')
  assert.equal(record.difficulty, 'hellfire')
  assert.match(await resumed('extract'), /accepted=1 skipped=0/)
  await resumed('archive')
  await assert.rejects(resumed('resume'), /No active game/)
  assert.deepEqual(readdirSync(join(root, 'records')), files)
})
