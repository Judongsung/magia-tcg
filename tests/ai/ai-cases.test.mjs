import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { CASE_FILE } from '../../scripts/ai-play/cases/extract.ts'
import { exportWins } from '../../scripts/ai-play/cases/export.ts'
import { balanced, GROUP, mixedSelector, MODE } from '../../scripts/ai-play/cases/select.ts'
import { verifiedNearLethal } from '../../scripts/ai-play/cases/nearLethal.ts'
import { caseSession, loadCases, replayAnswer } from '../../scripts/ai-play/cases/session.ts'
import { POLICY_COLUMNS } from '../../scripts/ai-training/policy/features.ts'
import { catalogHash } from '../../src/storage/battle/human.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'

async function prepare(t, states) {
  const root = mkdtempSync(join(tmpdir(), 'magia-cases-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cases = states.map((state, i) => ({ game: 'test-' + i, step: 1, deck: state.players[state.active].deckId, state }))

  writeFileSync(join(root, CASE_FILE), JSON.stringify({ catalog: await catalogHash(), cases }))

  return root
}

test('두 번째 좌석도 자기 패만 보고 공격하며 턴이 바뀌면 이후 정보를 받을 수 없다', async t => {
  const state = scenario('cult-false-god')
  state.active = 1
  state.players[1].hand = [{ cardId: 'neutral-missile', instanceId: state.nextInstanceId++ }]
  state.players[1].mana = 1
  const hidden = addUnit(state, 0, 'principia-guardian-heracles')
  hidden.concealedCost = 6
  addUnit(state, 1, 'emp-nagne')
  state.players[0].health = 2
  const root = await prepare(t, [state])
  const run = await caseSession(root)
  const first = run('case next')
  assert.match(first, /H1 neutral-missile/)
  assert.match(first, /E1 unknown/)
  assert.doesNotMatch(first, /cult-false-god|heracles|seed|test-0/)
  assert.equal(run('inspect E1'), 'unknown')
  assert.throws(() => run('submit'))
  assert.match(run('attack 1 hero'), /Turn complete/)
  assert.throws(() => run('deck'))
  const resumed = await caseSession(root)
  resumed('submit')
  const { cases, progress } = await loadCases(root)
  const after = replayAnswer(cases[0].state, progress.answers[0].inputs)
  assert.equal(after.result.winner, 1)
  assert.match(resumed('progress'), /1\/1/)
  const exported = await exportWins(root)
  assert.deepEqual(exported.accepted, [1])
  assert.equal(exported.stats.decisions, 1)
})

test('국면 풀이의 선택 도중 재개와 제출, 건너뛰기를 분리하고 다음 턴은 실행하지 않는다', async t => {
  const one = scenario('cult-false-god')
  one.players[0].hand.push({ cardId: 'cult-fanatic', instanceId: one.nextInstanceId++ })
  const root = await prepare(t, [one, scenario('emp-recruit'), scenario('emp-recruit')])
  const run = await caseSession(root)
  assert.match(run('play H1 2'), /choose/)
  assert.throws(() => run('submit'))
  const resumed = await caseSession(root)
  resumed('choose H2')
  resumed('submit')
  resumed('skip')
  assert.match(resumed('end'), /Turn complete/)
  assert.throws(() => resumed('end'))
  resumed('submit')
  const { progress } = await loadCases(root)
  assert.deepEqual(progress.answers.map(a => [a.skipped, a.inputs.length]), [[false, 1], [true, 0], [false, 1]])
  assert.equal((await exportWins(root)).stats.games, 0)
})

test('턴 종료 처리 중 상대가 중독으로 패배한 수순은 포함하고 이후 턴의 행동은 거절한다', async t => {
  const state = scenario('emp-recruit')
  state.players[1].health = 1
  state.players[1].statuses.poison = { applier: 0, sourceId: 99, stacks: 1, duration: null }
  const root = await prepare(t, [state])
  const run = await caseSession(root)
  run('end')
  run('submit')
  const { progress } = await loadCases(root)
  const { inputs } = progress.answers[0]
  const end = replayAnswer(state, inputs)
  assert.equal(end.turn, state.turn + 1)
  assert.deepEqual((await exportWins(root)).accepted, [1])
  const ordinary = scenario('emp-recruit')
  const extra = { turn: ordinary.turn + 1, owner: 1, action: { type: 'end-turn' } }
  assert.throws(() => replayAnswer(ordinary, [...inputs, extra]), /decision turn/)
})

test('검증·시험 시드와 제출 파일이 다른 국면집은 거부한다', async t => {
  for (const seed of [8, 9]) {
    const state = scenario('emp-recruit')
    state.seed = seed
    await assert.rejects(caseSession(await prepare(t, [state])), /Invalid/)
  }
  const root = await prepare(t, [scenario('emp-recruit')])
  const run = await caseSession(root)
  run('skip')
  writeFileSync(join(root, CASE_FILE), ' ', { flag: 'a' })
  await assert.rejects(caseSession(root), /mismatch/)
})

test('복수 선별 기준을 만족해도 경기 중복 없이 덱 사용량을 분산한다', () => {
  const rows = ['a', 'a', 'a', 'b', 'c'].map((deck, i) => ({
    deck, game: String(i), step: 1, group: GROUP.LETHAL, priority: 5 - i,
  }))
  assert.deepEqual(balanced([...rows, rows[0]], 3, MODE.LETHAL).map(p => p.deck), ['a', 'b', 'c'])
  const state = scenario('emp-recruit')
  const score = (_, __, candidates) => {
    const rows = new Int8Array(candidates.length * POLICY_COLUMNS.length)
    rows[POLICY_COLUMNS.indexOf('randomTags')] = 1
    rows[POLICY_COLUMNS.indexOf('newImmediate')] = 1

    return { rows, scores: candidates.map((_, i) => -i) }
  }
  const selector = mixedSelector(score, () => 0.5)
  for (let i = 0; i < 100; i++) {
    selector.observe({ game: String(i), step: 1, deck: String(i % 5) }, state, { type: 'end-turn' })
    selector.finishGame()
  }
  const selection = selector.select(100)
  assert.equal(new Set(selection.map(x => x.game)).size, 100)
  assert.deepEqual(Object.values(GROUP).map(group => selection.filter(p => p.group === group).length), [25, 20, 25, 20, 10, 0, 0])
})

test('유사 킬각은 영웅 공격과 교환이 모두 가능하고 승리 경로 없이 검사를 마친 경우만 인정한다', () => {
  const state = scenario('emp-recruit')
  state.players[0].mana = 0
  state.players[1].health = 4
  addUnit(state, 0, 'emp-nagne')
  assert.equal(verifiedNearLethal(state), false)
  addUnit(state, 1, 'emp-recruit')
  assert.equal(verifiedNearLethal(state, 1), false)
  assert.equal(verifiedNearLethal(state), true)
  addUnit(state, 0, 'emp-nagne')
  assert.equal(verifiedNearLethal(state), false)
})

test('공격 직후 턴 종료 시 중독으로 이길 수 있어도 유사 킬각에서 제외한다', () => {
  const state = scenario('emp-recruit')
  state.players[0].mana = 0
  state.players[1].health = 3
  state.players[1].statuses.poison = { applier: 0, sourceId: 99, stacks: 1, duration: null }
  addUnit(state, 0, 'emp-nagne')
  addUnit(state, 1, 'emp-recruit')
  assert.equal(verifiedNearLethal(state), false)
})
