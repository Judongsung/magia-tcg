import assert from 'node:assert/strict'
import test from 'node:test'
import { STATUS } from '../../src/constants/battle/mechanics.ts'
import { addStatus } from '../../src/game/battle/board/status.ts'
import { legalBattleActions } from '../../src/game/battle/index.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, pass } from '../helpers/actions.mjs'

test('중독은 해당 진영의 턴 시작에 현재 중첩만큼 피해를 주고 한 중첩씩 소모된다', () => {
  let state = scenario('neutral-missile')
  const opponent = state.players[1]
  const startingHealth = opponent.health
  const sourceId = state.players[0].hand[0].instanceId
  const unit = addUnit(state, 1, 'emp-recruit')
  unit.statuses = {}
  unit.health = unit.maxHealth = 10

  addStatus(opponent.statuses, STATUS.POISON, 0, sourceId, 2, 1)
  addStatus(opponent.statuses, STATUS.POISON, 0, sourceId, 1, 5)
  addStatus(unit.statuses, STATUS.POISON, 0, sourceId, 3)
  assert.equal(opponent.statuses.poison.duration, null)

  for (const [index, totalDamage] of [3, 5, 6].entries()) {
    state = pass(state)
    const player = state.players[1]
    const minion = player.board[0]

    assert.equal(player.health, startingHealth - totalDamage)
    assert.equal(minion.health, 10 - totalDamage)
    assert.equal(player.statuses.poison?.stacks, [2, 1, undefined][index])
    assert.equal(minion.statuses.poison?.stacks, [2, 1, undefined][index])

    state = pass(state)
    assert.equal(state.players[1].health, startingHealth - totalDamage)
    assert.equal(state.players[1].board[0].health, 10 - totalDamage)
  }
})

test('독성의 연명은 중독된 적에게만 사용하여 중첩을 하나 추가하고 한 장을 뽑는다', () => {
  const state = scenario('suwume-prolong')
  const victim = addUnit(state, 1, 'emp-recruit')
  addUnit(state, 1, 'emp-recruit')
  const source = state.players[0].hand[0]
  const playActions = () => legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)

  assert.deepEqual(playActions(), [])

  victim.statuses = {}
  addStatus(victim.statuses, STATUS.POISON, 0, source.instanceId, 2)
  assert.equal(playActions().length, 1)

  const drawn = state.players[0].deck.at(-1)
  const done = play(state)

  assert.equal(done.players[1].board[0].statuses.poison.stacks, 3)
  assert.equal(done.players[1].board[1].statuses?.poison, undefined)
  assert.deepEqual(done.players[0].hand, [drawn])
})

test('스우메의 분신은 양쪽 모두 위치 선택 없이 소환되고 추가 드로우와 등장 효과를 처리한다', () => {
  for (const owner of [0, 1]) {
    const state = scenario('emp-recruit')
    const player = state.players[owner]
    const ally = addUnit(state, owner, 'emp-recruit')
    const extra = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
    const fragment = { cardId: 'suwume-fragment', instanceId: state.nextInstanceId++ }

    state.deferOpponentChoices = true
    player.hand = []
    player.deck = [extra, fragment]
    drawCards(state, owner, 1)
    runEffects(state)

    const summoned = player.board.find(unit => unit?.instanceId === fragment.instanceId)

    assert.equal(state.pendingSummon, null)
    assert.ok(summoned)
    assert.deepEqual(player.hand, [extra])
    assert.equal(ally.statuses[STATUS.POISON].stacks, 1)
    assert.equal(summoned.statuses[STATUS.LIFESTEAL].applier, 1 - owner)
  }
})

test('사도의 독계는 덱 또는 무덤에서 두 후보 중 한 장을 찾고 후보가 없으면 한 장 뽑는다', () => {
  const searches = [
    { zone: 'deck', cardId: 'suwume-god' },
    { zone: 'graveyard', cardId: 'suwume-serpentia' },
    { zone: 'deck', cardId: 'emp-recruit', fallback: true },
  ]

  for (const { zone, cardId, fallback } of searches) {
    const state = scenario('suwume-apostle-omen')
    const player = state.players[0]
    const target = { cardId, instanceId: state.nextInstanceId++ }
    const decoy = { cardId: 'emp-guard', instanceId: state.nextInstanceId++ }

    player.deck = []
    player[zone].push(target)
    if (!fallback) player.deck.push(decoy)

    const resolved = play(state)

    assert.deepEqual(resolved.players[0].hand, [target])
    assert.equal(resolved.players[0][zone].some(card => card.instanceId === target.instanceId), false)
    assert.equal(resolved.players[0].deck.length, fallback ? 0 : 1)
  }
})

test('폭독은 하수인이 죽을 때 남아 있는 중독 중첩만큼 조종자에게 피해를 준다', () => {
  const state = scenario('suwume-burst')
  const victim = addUnit(state, 1, 'emp-recruit')
  const other = addUnit(state, 1, 'emp-recruit')

  victim.statuses = { poison: { applier: 0, sourceId: 1, stacks: 3, duration: null } }

  const done = play(state)

  assert.equal(done.players[1].health, state.players[1].health - 3)
  assert.deepEqual(done.history.find(entry => entry.kind === 'play').targetIds, [victim.instanceId])
  assert.deepEqual(done.players[1].board[1], other)
  assert.equal(done.players[1].board[0], null)
  assert.equal(done.players[1].graveyard.at(-1).instanceId, victim.instanceId)
})
