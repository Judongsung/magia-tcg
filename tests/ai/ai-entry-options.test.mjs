import test from 'node:test'
import assert from 'node:assert/strict'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { encodeCandidates, policyColumns, POLICY_VERSION, TARGET_BRANCH_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { ENTRY_COLUMNS } from '../../scripts/ai-training/policy/entryOptions.ts'

function options(state, slot = 0) {
  const { candidates } = policyActions(state, 0)
  const choice = candidates.find(c => c.action.type === 'summon' && c.action.slot === slot)
  assert.ok(choice)
  const before = structuredClone(state)
  const row = encodeCandidates(state, 0, [choice])
  const old = encodeCandidates(state, 0, [choice], TARGET_BRANCH_VERSION)

  assert.deepEqual(state, before)
  assert.deepEqual(row.slice(0, old.length), old)
  assert.equal(row.length, policyColumns(POLICY_VERSION).length)
  return { action: choice.action, ...Object.fromEntries(ENTRY_COLUMNS.map((key, i) => [key.slice(6), row[old.length + i]])) }
}

function addExile(state, cardId) {
  const entry = { cardId, instanceId: state.nextInstanceId++ }
  state.players[0].exile.push(entry)
  return entry
}

test('등장 시 선택할 수 있는 적만 집계하고 대상이 없으면 유폐 신호가 없다', () => {
  const state = scenario('hanna-backstage-runner')
  addUnit(state, 1, 'emp-recruit', ['stealth'])
  addUnit(state, 1, 'emp-recruit', ['immune'])
  addUnit(state, 1, 'hanna-trickster')
  const empty = options(state)
  assert.equal(empty.exile, 0)
  assert.equal(empty.enemies, 0)
  assert.ok(!applyBattleAction(state, 0, empty.action).pendingChoice)

  const unit = addUnit(state, 1, 'emp-recruit')
  unit.attack = 7
  const other = addUnit(state, 1, 'emp-recruit')
  const found = options(state)
  assert.deepEqual([found.exile, found.enemies, found.enemyAttack], [1, 2, 7])
  const after = applyBattleAction(state, 0, found.action)
  assert.deepEqual(after.pendingChoice.options.branches.map(b => b.choice[1]), [unit.instanceId, other.instanceId])
})

test('유폐에서 복귀할 하수인의 조건과 소환 후 전장 여유를 확인한다', () => {
  const state = scenario('hanna-empty-cell-warden')
  addExile(state, 'hanna-empty-cell-warden')
  addExile(state, 'hanna-trickster')
  assert.equal(options(state).moveCard, 0)
  const unit = addExile(state, 'emp-guard')
  const entry = options(state)
  assert.deepEqual([entry.moveCard, entry.toBoard, entry.cards, entry.cardCost], [1, 1, 1, 2])
  const after = applyBattleAction(state, 0, entry.action)
  assert.equal(after.pendingChoice.options.branches[0].choice[1], unit.instanceId)

  for (let i = 0; i < 5; i++) addUnit(state, 0, 'emp-recruit')
  const full = options(state, 5)
  assert.deepEqual([full.toBoard, full.cards, full.moveCard], [0, 0, 0])
  assert.ok(!applyBattleAction(state, 0, full.action).pendingChoice)
})

test('마지막 칸에서는 손패로만 회수할 수 있고 토큰 소환을 기대하지 않는다', () => {
  for (const id of ['hanna-lockpick-familiar', 'emp-nagne-duo']) {
    const state = scenario(id)
    addExile(state, 'emp-guard')
    if (id === 'emp-nagne-duo') assert.equal(options(state).summon, 1)
    for (let i = 0; i < 5; i++) addUnit(state, 0, 'emp-recruit')
    const last = options(state, 5)
    assert.equal(last.summon, 0)
    assert.equal(last.toHand, Number(id === 'hanna-lockpick-familiar'))
    assert.equal(last.toBoard, 0)
  }
})

test('등장 시 본인을 다른 아군으로 집계하지 않고 이동 성공 후의 보상도 확정하지 않는다', () => {
  const state = scenario('hanna-cell-magician')
  assert.equal(options(state).moveCard, 0)
  addUnit(state, 0, 'emp-recruit')
  const entry = options(state, 1)
  assert.equal(entry.allies, 1)
  assert.equal(entry.moveCard, 1)
  assert.equal(entry.buff, 0)
})

test('비공개 하수인의 실제 능력치와 태그는 등장 입력에 노출되지 않는다', () => {
  const state = scenario('hanna-trickster')
  const unit = addUnit(state, 1, 'emp-recruit')
  unit.concealedCost = 2
  const first = options(state)
  unit.cardId = 'hanna-trickster'
  unit.tags = ['immune']
  unit.attack = 42
  assert.deepEqual(options(state), first)
})

test('정체불명은 대체 카드의 비용 대신 공개된 비용으로 대상 제한을 검사한다', () => {
  const state = scenario('hanna-backstage-runner')
  const unit = addUnit(state, 1, 'emp-recruit')
  unit.concealedCost = 4
  assert.equal(options(state).enemies, 0)
  unit.concealedCost = 2
  assert.equal(options(state).enemies, 1)
})

test('등장 조건은 소환한 본인을 포함하고 손에서 빠진 카드는 제외한다', () => {
  const card = { id: 'test-entry-condition', cost: 2, type: 'unit', tags: [], attack: 1, health: 2, effects: [
    { type: 'buff', trigger: 'onEnter', target: 'self', attack: 1, health: 1,
      conditions: [{ type: 'unitCount', side: 'friendly', min: 1 }] },
    { type: 'draw', trigger: 'onEnter', amount: 1, conditions: [{ type: 'handCard', side: 'friendly', min: 1 }] },
  ] }
  const state = scenario(card.id, undefined, [card])
  const row = options(state)
  assert.deepEqual([row.buff, row.draw], [1, 0])
  const after = applyBattleAction(state, 0, row.action)
  assert.equal(after.players[0].board[0].attack, 2)
  assert.equal(after.players[0].hand.length, 0)
})

test('고정 위치의 하수인을 되살릴 자리에 본인을 소환하면 대상에서 빠진다', () => {
  const card = { id: 'test-entry-slot', cost: 3, type: 'unit', tags: [], attack: 1, health: 2,
    effects: [], designatedSlot: 2 }
  const state = scenario('hanna-empty-cell-warden', undefined, [card])
  addExile(state, card.id)
  const blocked = options(state, 1)
  const available = options(state, 2)
  assert.deepEqual([blocked.cards, available.cards], [0, 1])
  assert.ok(!applyBattleAction(state, 0, blocked.action).pendingChoice)
  assert.ok(applyBattleAction(state, 0, available.action).pendingChoice)
})

test('빈칸 지정 소환은 빈칸을 대상으로 찾지 않고 소환 가능 여부를 확인한다', () => {
  for (const whole of [false, true]) {
    const card = { id: 'test-entry-space', cost: 1, type: 'unit', tags: whole ? ['ironMountain'] : [],
      attack: 2, health: 2, effects: [{ type: 'summon', trigger: 'onEnter', cardId: 'emp-recruit',
        target: 'chosenFriendlyEmptySlot', amount: 1 }] }
    const state = scenario(card.id, undefined, [card])
    const entry = options(state)
    const after = applyBattleAction(state, 0, entry.action)

    assert.equal(!!after.pendingSummon, !whole)
    assert.equal(entry.summon, Number(!whole))
  }
})
