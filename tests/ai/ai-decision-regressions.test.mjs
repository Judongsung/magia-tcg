import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById } from '../../src/game/cards/registry.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { ACTION_STRATEGIES } from '../../src/game/ai/strategies/index.ts'
import { resolveOpponentChoices } from '../../src/game/ai/strategies/beam/opponentChoices.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const END_TURN = { type: 'end-turn' }

function opponentTurn(cardId, customCards) {
  const state = scenario(cardId, undefined, customCards)

  state.active = 1
  state.turn = 10
  state.deferOpponentChoices = true
  state.players[1].hand = state.players[0].hand
  state.players[0].hand = []
  state.players[1].powerUsed = true

  return state
}

test('턴을 종료하면 탈진으로 이기는 상황에서 상대 회복 하수인을 처치하지 않는다', () => {
  const definition = { ...cardsById.get('emp-guard'), id: 'test-death-healer', tags: ['taunt'],
    effects: [{ trigger: 'onDeath', type: 'heal', target: 'friendlyHero', amount: 3 }] }
  const state = opponentTurn('emp-recruit', [definition])
  const [enemy, own] = state.players
  const guard = addUnit(state, 1, 'emp-guard', ['taunt'])
  const healer = { cardId: definition.id, instanceId: state.nextInstanceId++ }
  placeUnit(state, 0, 0, healer)

  own.hand = []
  own.mana = 0
  enemy.health = 1
  enemy.deck = []
  enemy.fatigue = 0
  enemy.board[0].health = guard.attack

  const chosen = ACTION_STRATEGIES.standard(state, 1)
  const exchange = applyBattleAction(state, 1, { type: 'attack', attackerId: guard.instanceId, target: healer.instanceId })

  assert.deepEqual(chosen, END_TURN)
  assert.equal(applyBattleAction(state, 1, chosen).result.winner, 1)
  assert.equal(exchange.players[0].health, 4)
  assert.equal(applyBattleAction(exchange, 1, END_TURN).result, null)
})

test('탈진만으로 승리할 수 없으면 먼저 영웅을 공격하고 턴을 끝내 처치한다', () => {
  const state = opponentTurn('emp-recruit')
  const [enemy, own] = state.players
  const attacker = addUnit(state, 1, 'emp-recruit')

  own.hand = []
  own.mana = 0
  enemy.health = 2
  enemy.deck = []
  enemy.fatigue = 0

  const attack = ACTION_STRATEGIES.standard(state, 1)

  assert.equal(applyBattleAction(state, 1, END_TURN).result, null)
  assert.deepEqual(attack, { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })

  const afterAttack = applyBattleAction(state, 1, attack)
  const finish = ACTION_STRATEGIES.standard(afterAttack, 1)

  assert.deepEqual(finish, END_TURN)
  assert.equal(applyBattleAction(afterAttack, 1, finish).result.winner, 1)
})

test('프로젝트를 착수할 수 있어도 마나 결정과 영웅 능력으로 처치할 수 있으면 우선한다', () => {
  const state = opponentTurn('system-second-mana')
  const [enemy, own] = state.players
  const token = { type: 'mana-token', instanceId: own.hand[0].instanceId }

  own.heroId = 'hero-serpentia'
  own.mana = 1
  own.powerUsed = false
  own.hand.unshift({ cardId: 'principia-city-labyrinth', instanceId: state.nextInstanceId++ })
  enemy.health = 1

  const chosen = ACTION_STRATEGIES.standard(state, 1)
  const boosted = applyBattleAction(state, 1, chosen)
  const power = ACTION_STRATEGIES.standard(boosted, 1)

  assert.deepEqual(chosen, token)
  assert.equal(power.type, 'hero-power')
  assert.equal(applyBattleAction(boosted, 1, power).result.winner, 1)
})

test('전장이 가득 차서 하수인을 낼 수 없으면 마나 결정을 보존한다', () => {
  const state = opponentTurn('system-second-mana')
  const player = state.players[1]
  const token = { type: 'mana-token', instanceId: player.hand[0].instanceId }

  player.mana = 1
  player.hand.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++ })
  for (let slot = 0; slot < player.board.length; slot++) addUnit(state, 1, 'emp-recruit').attacked = true

  const boosted = applyBattleAction(state, 1, token)

  assert.deepEqual(legalBattleActions(boosted, 1).map(action => action.type).sort(), ['end-turn', 'surrender'])
  assert.deepEqual(ACTION_STRATEGIES.standard(state, 1), END_TURN)
})

test('덱이 비어도 공개 턴 시드에 따라 무작위 효과가 네 대상 모두에 분산된다', () => {
  const state = scenario('tower-measuring-golem')
  const action = { type: 'summon', instanceId: state.players[0].hand[0].instanceId, slot: 0 }
  const hits = [0, 0, 0, 0]

  state.players[0].deck = []
  state.players[0].stats.spellsPlayed = 1
  for (let slot = 0; slot < 3; slot++) addUnit(state, 1, 'emp-guard')
  for (let turn = 1; turn <= 240; turn++) {
    state.turn = turn
    const { view } = planningPosition(state, 0)
    const enemy = applyBattleAction(view, 0, action).players[1]
    const target = enemy.board.findIndex(unit => unit && unit.health < unit.maxHealth)

    if (target < 0) assert.ok(enemy.health < state.players[1].health)
    hits[target < 0 ? 3 : target]++
  }
  assert.ok(hits.every(count => count >= 35 && count <= 85), hits.join(', '))

  const hidden = structuredClone(state)

  hidden.randomState ^= 0xffff
  assert.deepEqual(planningPosition(hidden, 0), planningPosition(state, 0))
})

test('정체를 가린 뒤에도 공개된 연결과 합법 공격 대상이 보존된다', () => {
  const state = scenario('emp-recruit')
  const linked = addUnit(state, 1, 'emp-recruit')
  const hidden = addUnit(state, 0, 'principia-unleashed-yokai')
  const targets = position => legalBattleActions(position, 0).filter(action => action.type === 'attack').map(action => action.target)

  hidden.concealedCost = 6
  hidden.links = [linked.instanceId]
  linked.links = [hidden.instanceId]

  const { view } = planningPosition(state, 1)

  assert.deepEqual(targets(state), [linked.instanceId])
  assert.deepEqual(targets(view), targets(state))
  assert.notEqual(view.players[0].board[0].cardId, hidden.cardId)
  assert.notEqual(view.players[0].board[0].attack, hidden.attack)
})

test('상대가 죽음 효과로 두 하수인을 어느 자리에 소환해도 이어지는 처치를 선택한다', () => {
  const state = opponentTurn('emp-recruit')
  const small = addUnit(state, 1, 'emp-recruit')
  const finisher = addUnit(state, 1, 'emp-guard')
  const blocker = addUnit(state, 0, 'seria-cocoon-sentinel', ['taunt'])
  const decide = ACTION_STRATEGIES['beam-combined']

  state.players[1].mana = 0
  state.players[1].hand = []
  state.players[0].health = 5
  finisher.attack = 5
  blocker.health = 1

  const chosen = decide(state, 1)
  const interrupted = applyBattleAction(state, 1, chosen)
  let responses = [interrupted]

  assert.deepEqual(chosen, { type: 'attack', attackerId: small.instanceId, target: blocker.instanceId })
  for (let placement = 0; placement < 2; placement++) {
    responses = responses.flatMap(position => legalBattleActions(position, 0)
      .filter(action => action.type === 'place-summon')
      .map(action => applyBattleAction(position, 0, action)))
  }
  assert.equal(responses.length, 30)
  assert.ok(responses.every(position => applyBattleAction(position, 1, decide(position, 1)).result?.winner === 1))

  const budget = { limit: 8, used: 0 }
  const partial = resolveOpponentChoices(interrupted, 1, state.turn, budget, () => 0)

  assert.ok(partial.state)
  assert.equal(partial.forcedWin, false)
  assert.equal(budget.used, budget.limit)
})

test('상대가 교체할 자리에 따라 도발 하수인을 남길 수 있으면 확정 처치로 평가하지 않는다', () => {
  const state = opponentTurn('emp-recruit')
  const taunt = addUnit(state, 0, 'emp-guard', ['taunt'])

  addUnit(state, 0, 'emp-medic')
  addUnit(state, 1, 'emp-recruit')
  state.players[0].health = 1
  state.pendingSummon = { controller: 0, boardOwner: 0, cardId: 'emp-recruit', remaining: 1, placedSlots: [], replace: true }

  const replies = legalBattleActions(state, 0).map(action => applyBattleAction(state, 0, action))
  const canAttackHero = position => legalBattleActions(position, 1).some(action => action.type === 'attack' && action.target === 'hero')
  const result = resolveOpponentChoices(state, 1, state.turn, { used: 0, limit: 128 }, () => 0)

  assert.deepEqual(replies.map(canAttackHero), [true, false])
  assert.equal(result.forcedWin, false)
  assert.equal(result.state.players[0].board[0].instanceId, taunt.instanceId)
})
