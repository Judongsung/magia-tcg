import test from 'node:test'
import assert from 'node:assert/strict'
import { turnProof, verifyTurnWin, PROOF } from '../../scripts/ai-training/policy/turnProof.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function setup() {
  const state = scenario('emp-nagne')
  const [player, enemy] = state.players
  assert.equal(state.active, 0)
  player.mana = 0
  player.hand = []
  player.powerUsed = true
  enemy.deck = [{ cardId: 'emp-nagne', instanceId: state.nextInstanceId++ }]
  enemy.health = 4
  const strikes = [0, 1].map(() => ({
    type: 'attack', attackerId: addUnit(state, 0, 'emp-nagne').instanceId, target: 'hero',
  }))

  return { state, strikes, end: { type: 'end-turn' } }
}

test('공격 순서가 서로 다른 승리 경로를 모두 인정하고 탐색 중단을 오답에서 제외한다', () => {
  const { state, strikes, end } = setup()
  const before = structuredClone(state)
  const check = turnProof(state)
  for (const action of strikes) {
    const result = check(action)
    assert.equal(result.status, PROOF.WIN)
    assert.ok(verifyTurnWin(state, result.line))
    assert.equal(check(action, undefined, 1).status, PROOF.LIMIT)
    assert.equal(check(action, result.line, 1).status, PROOF.WIN)
  }
  assert.equal(check(end).status, PROOF.LOSS)
  assert.deepEqual(state, before)
})

test('턴 종료 이후 중독으로 승리하는 경로를 포함한다', () => {
  const { state, end } = setup()
  state.players[1].health = 1
  state.players[1].statuses.poison = { applier: 0, sourceId: 99, stacks: 1, duration: null }
  assert.equal(turnProof(state)(end).status, PROOF.WIN)
})

test('공격을 소모해 이번 턴 승리 기회가 사라지는 수와 숨은 상태를 구분한다', () => {
  const { state, strikes, end } = setup()
  const victim = addUnit(state, 1, 'emp-nagne')
  const trade = { ...strikes[0], target: victim.instanceId }
  assert.equal(turnProof(state)(trade).status, PROOF.LOSS)
  assert.equal(turnProof(state)(strikes[0]).status, PROOF.WIN)
  victim.concealedCost = 2
  assert.equal(turnProof(state)(trade).status, PROOF.HIDDEN)
  delete victim.concealedCost
  state.players[1].deck[0].cardId = 'cult-fanatic'
  assert.equal(turnProof(state)(end).status, PROOF.HIDDEN)
})
