import { readFileSync } from 'node:fs'
import { ACTION_STRATEGIES } from '../../src/game/ai/strategies/index.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseBeamAction } from '../../src/game/ai/strategies/beam/index.ts'
import { chooseStandardAction } from '../../src/game/ai/strategies/standard.ts'
import { applyBattleAction, createBattle } from '../../src/game/battle/index.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { AI_SETTINGS, DEFAULT_AI_STRATEGY } from '../../src/constants/battle/ai.ts'
import { BATTLE_RULES, MANA_TOKEN_ID } from '../../src/constants/battle/rules.ts'
import { evaluatePosition } from '../../src/game/ai/evaluate.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'

function projectOpening() {
  const pair = ['deck-empire', 'hellfire-joshua'].map(id => decks.find(deck => deck.id === id))
  let state = createBattle(pair, { seed: 44, deferOpponentChoices: true })

  for (const owner of [0, 1]) state = applyBattleAction(state, owner, chooseStandardAction(state, owner))

  return applyBattleAction(state, 0, { type: 'end-turn' })
}

function drawOpening(cardId = 'association-recommendation') {
  const state = projectOpening()
  const player = state.players[1]

  player.hand = [{ cardId, instanceId: state.nextInstanceId++ }]
  player.powerUsed = true
  player.maxMana = cardsById.get(cardId).cost
  player.mana = player.maxMana
  player.deck = Array.from({ length: 5 }, () => ({ cardId: 'neutral-deep-study', instanceId: state.nextInstanceId++ }))

  return state
}

test('사용 가능한 마나만 평가하고 턴을 넘긴 뒤에는 동점인 드로우를 우선한다', () => {
  const state = drawOpening()
  const noMana = { ...AI_SETTINGS, MANA_VALUE: 0 }
  const manaValue = position => evaluatePosition(position, 1, DEFAULT_AI_STRATEGY) -
    evaluatePosition(position, 1, DEFAULT_AI_STRATEGY, noMana)
  const pass = applyBattleAction(state, 1, { type: 'end-turn' })

  assert.ok(Math.abs(manaValue(state) - AI_SETTINGS.MANA_VALUE) < 1e-9)
  assert.equal(pass.players[1].mana, 1)
  assert.equal(manaValue(pass), 0)
  for (const choose of [chooseDefaultAction, chooseBeamAction]) {
    const budget = { limit: 128, used: 0 }
    const action = choose(state, 1, undefined, budget)

    assert.equal(action.type, 'cast')
    assert.equal(action.instanceId, state.players[1].hand[0].instanceId)
    assert.equal(budget.used, 3)
  }
})

test('다음 턴 드로우를 위한 덱이나 패 공간이 부족하면 동점에서 카드를 아낀다', () => {
  const state = drawOpening()
  const player = state.players[1]

  player.deck.length = 1
  assert.equal(chooseDefaultAction(state, 1).type, 'end-turn')
  player.deck.length = 0
  assert.equal(chooseDefaultAction(state, 1).type, 'end-turn')

  const full = drawOpening('neutral-insight')
  const hand = full.players[1].hand

  while (hand.length < BATTLE_RULES.HAND_LIMIT) {
    hand.push({ cardId: 'neutral-deep-study', instanceId: full.nextInstanceId++ })
  }
  assert.equal(chooseDefaultAction(full, 1).type, 'end-turn')
})

test('할인된 카드와 드로우 카드의 패 순서가 바뀌어도 동점 판정을 유지한다', () => {
  const state = scenario('association-recommendation')
  const player = state.players[0]

  state.active = 0
  player.health = 15
  player.maxMana = 3
  player.mana = 1
  player.powerUsed = true
  player.hand.push({ instanceId: state.nextInstanceId++, cardId: 'neutral-deep-study', costAdjustment: -1 })
  player.deck = []

  for (const expected of ['end-turn', 'cast']) {
    player.deck.push({ instanceId: state.nextInstanceId++, cardId: 'tower-research-note' })
    assert.equal(chooseDefaultAction(state, 0).type, expected)
    player.hand.reverse()
    assert.equal(chooseDefaultAction(state, 0).type, expected)
  }
})

test('마나 결정의 손패 보유 가점은 최대 마나에 따라 줄어들고 다른 카드에는 적용되지 않는다', () => {
  const state = projectOpening()
  const player = state.players[1]
  const token = player.hand.find(card => card.cardId === MANA_TOKEN_ID)
  const baseline = { ...AI_SETTINGS, MANA_TOKEN_RESERVE: 0 }
  const bonus = () => evaluatePosition(state, 1, DEFAULT_AI_STRATEGY) -
    evaluatePosition(state, 1, DEFAULT_AI_STRATEGY, baseline)

  player.maxMana = 1
  const early = bonus()
  player.maxMana = 2
  const mid = bonus()
  player.maxMana = AI_SETTINGS.MANA_TOKEN_RESERVE_FADE
  assert.ok(Math.abs(early - AI_SETTINGS.MANA_TOKEN_RESERVE) < 1e-9)
  assert.ok(Math.abs(mid - AI_SETTINGS.MANA_TOKEN_RESERVE / 2) < 1e-9)
  assert.equal(bonus(), 0)
  player.maxMana = 1
  player.hand = player.hand.filter(card => card !== token)
  assert.equal(bonus(), 0)
})

test('빔 탐색은 1마나에서 동전 이후의 소환을 비교하고, 쓸 곳이 없으면 프로젝트를 착수한다', () => {
  const state = projectOpening()
  const player = state.players[1]
  const token = player.hand.find(card => card.cardId === 'system-second-mana')
  const project = player.hand.find(card => card.cardId === 'principia-city-labyrinth')
  const first = chooseBeamAction(state, 1)

  assert.deepEqual(first, { type: 'mana-token', instanceId: token.instanceId })
  const second = chooseBeamAction(applyBattleAction(state, 1, first), 1)

  assert.equal(second.type, 'summon')
  const summoned = player.hand.find(card => card.instanceId === second.instanceId)

  assert.equal(cardsById.get(summoned.cardId).cost, 2)
  player.hand = [token, project]
  player.powerUsed = true
  assert.deepEqual(chooseBeamAction(state, 1), { type: 'start-project', instanceId: project.instanceId })
})

test('실전 빔 탐색이 비공개 정체불명 하수인의 일반 공격을 선택한다', () => {
  const state = projectOpening()
  const attacker = addUnit(state, 1, 'principia-guardian-heracles')

  state.players[1].hand = []
  state.players[1].powerUsed = true
  attacker.concealedCost = 6

  assert.ok(state.players[0].health > attacker.attack)
  assert.deepEqual(chooseDefaultAction(state, 1), { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
})

test('빔 탐색은 실제 숨은 패·정체·난수에 의존하지 않으며 두 전략 모두 미리보기 상한을 지킨다', () => {
  const state = projectOpening()
  const target = addUnit(state, 0, 'principia-infi-forbidden-tome')

  target.concealedCost = 6
  const hidden = structuredClone(state)
  const original = structuredClone(state)

  hidden.players[0].hand[0].cardId = 'emp-recruit'
  hidden.players[0].board[0].cardId = 'principia-unleashed-yokai'
  hidden.randomState = 999
  for (const player of hidden.players) player.deck.reverse()

  assert.deepEqual(chooseBeamAction(state, 1), chooseBeamAction(hidden, 1))
  for (const choose of [chooseStandardAction, chooseBeamAction]) {
    const budget = { limit: 2, used: 0 }
    const action = choose(state, 1, undefined, budget)

    assert.ok(budget.used > 0 && budget.used <= budget.limit)
    assert.doesNotThrow(() => applyBattleAction(state, 1, action))
  }
  assert.deepEqual(state, original)
})

test('실제 협회 전장에서 빔 64와 128이 제재를 쓰기 전에 공격 두 번으로 승리한다', () => {
  const path = new URL('../../scripts/ai-simulation/pattern/cases/two-attack-finish.json', import.meta.url)
  const { state } = JSON.parse(readFileSync(path, 'utf8'))

  for (const limit of [64, 128]) {
    let position = state

    for (let hit = 0; hit < 2; hit++) {
      const budget = { limit, used: 0 }
      const action = ACTION_STRATEGIES['beam-combined'](position, state.active, undefined, budget)

      assert.equal(action.type, 'attack')
      assert.equal(action.target, 'hero')
      assert.ok(budget.used <= limit)
      position = applyBattleAction(position, state.active, action)
    }
    assert.equal(position.result.winner, state.active)
  }
})
