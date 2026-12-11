import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../../src/catalog/decks/index.ts'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { playableOfficialHeroes } from '../../src/catalog/heroes/index.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../../src/game/battle/index.ts'
import { chooseStandardAction, decisionOwner } from '../../src/game/ai/strategies/standard.ts'
import { planningPosition } from '../../src/game/ai/planning.ts'
import { chooseMulligan } from '../../src/game/ai/mulligan.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function enemyTurn(hero, customCards) {
  const state = scenario('emp-recruit', undefined, customCards)

  state.deferOpponentChoices = true
  state.active = 1
  state.players[1].heroId = hero
  state.players[1].mana = 2
  state.players[1].hand = []

  return state
}

test('장비 덱은 장착할 하수인과의 조합에 따라 같은 장비의 멀리건을 바꾼다', () => {
  const player = {
    deckId: 'deck-empire-arsenal',
    hand: [{ instanceId: 1, cardId: 'emp-blade' }, { instanceId: 2, cardId: 'emp-pyeonggang' }],
  }

  assert.ok(chooseMulligan(player).replace.includes(1))

  player.hand[1].cardId = 'emp-recruit'
  assert.ok(!chooseMulligan(player).replace.includes(1))
})

test('AI는 첫 1마나로 도시 미궁을 시작하고 마나 결정을 보존한다', () => {
  const empireDeck = decks.find(deck => deck.id === 'deck-empire')
  const joshuaDeck = decks.find(deck => deck.id === 'hellfire-joshua')
  let state = createBattle([empireDeck, joshuaDeck], { seed: 44, startingPlayer: 0, deferOpponentChoices: true })

  for (const owner of [0, 1]) state = applyBattleAction(state, owner, chooseStandardAction(state, owner))
  state = applyBattleAction(state, 0, { type: 'end-turn' })

  const player = state.players[1]
  const token = player.hand.find(card => card.cardId === 'system-second-mana')
  const project = { cardId: 'principia-city-labyrinth', instanceId: state.nextInstanceId++ }
  const absorber = { cardId: 'principia-mana-absorber', instanceId: state.nextInstanceId++ }

  assert.ok(token)
  player.hand = [project, token, absorber]

  const playToken = { type: 'mana-token', instanceId: token.instanceId }
  const boosted = applyBattleAction(state, 1, playToken)

  assert.equal(player.mana, 1)
  assert.ok(legalBattleActions(boosted, 1).some(action => action.type === 'summon' && action.instanceId === absorber.instanceId))
  assert.deepEqual(chooseStandardAction(state, 1), { type: 'start-project', instanceId: project.instanceId })

  const started = applyBattleAction(state, 1, chooseStandardAction(state, 1))

  assert.equal(started.players[1].project.cardId, project.cardId)
  assert.ok(started.players[1].hand.some(card => card.instanceId === token.instanceId))
  assert.deepEqual(chooseStandardAction(started, 1), { type: 'end-turn' })

  const unaffordable = structuredClone(state)
  const taxedProject = unaffordable.players[1].hand.find(card => card.instanceId === project.instanceId)

  taxedProject.costAdjustment = 1
  assert.deepEqual(chooseStandardAction(unaffordable, 1), playToken)

  const lethal = structuredClone(state)
  const attacker = addUnit(lethal, 1, 'emp-recruit')

  lethal.players[0].health = attacker.attack
  assert.deepEqual(chooseStandardAction(lethal, 1), { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
})

test('표준 AI는 보호막이 있는 사본 대신 실제로 처치할 수 있는 하수인에게 피해를 준다', () => {
  const state = enemyTurn('hero-moses')
  const shielded = addUnit(state, 0, 'emp-recruit', ['shield'])
  const exposed = addUnit(state, 0, 'emp-recruit')

  shielded.health = exposed.health = 1

  const before = structuredClone(state)
  const action = chooseStandardAction(state, 1)
  const after = applyBattleAction(state, 1, action)

  assert.equal(action.type, 'hero-power')
  assert.equal(after.players[0].board[1], null)
  assert.ok(after.players[0].board[0].tags.includes('shield'))
  assert.deepEqual(state, before)
  assert.deepEqual(chooseStandardAction(state, 1), action)
})

test('상대의 숨은 손패와 양쪽 덱 순서가 달라도 같은 수를 고르고 즉시 승리를 우선한다', () => {
  const state = enemyTurn('hero-moses')
  const attacker = addUnit(state, 1, 'emp-recruit')

  state.players[0].health = attacker.attack

  const hidden = structuredClone(state)

  hidden.players[0].hand[0].cardId = 'emp-pyeonggang'
  for (const player of hidden.players) player.deck.reverse()

  assert.deepEqual(planningPosition(state, 1), planningPosition(hidden, 1))

  const action = chooseStandardAction(hidden, 1)

  assert.deepEqual(action, { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
  assert.equal(applyBattleAction(state, 1, action).result.winner, 1)
})

test('단일 행동 AI는 비공개 헤라클레스로 비치명 공격과 영웅 처치를 선택할 수 있다', () => {
  const state = enemyTurn('hero-moses')
  const attacker = addUnit(state, 1, 'principia-guardian-heracles')
  const attack = { type: 'attack', attackerId: attacker.instanceId, target: 'hero' }

  state.players[1].mana = 0
  state.players[0].health = attacker.attack + 1
  attacker.concealedCost = 6

  assert.ok(legalBattleActions(state, 1).some(action =>
    action.type === 'attack' && action.attackerId === attacker.instanceId))
  assert.deepEqual(chooseStandardAction(state, 1), attack)

  state.players[0].health = attacker.attack
  assert.deepEqual(chooseStandardAction(state, 1), attack)
  assert.equal(applyBattleAction(state, 1, attack).result.winner, 1)

  state.players[0].health = attacker.attack + 1
  delete attacker.concealedCost
  assert.deepEqual(chooseStandardAction(state, 1), attack)
})

test('AI는 비공개 하수인의 합공으로 영웅을 처치하고 도발이 막으면 그 하수인을 공격한다', () => {
  const state = enemyTurn('hero-moses')
  const hidden = addUnit(state, 1, 'principia-guardian-heracles')
  const absorber = addUnit(state, 1, 'principia-mana-absorber')

  hidden.concealedCost = 6
  absorber.concealedCost = 2
  state.players[1].mana = 0
  state.players[0].health = hidden.attack + absorber.attack

  const blocked = structuredClone(state)

  const taunt = addUnit(blocked, 0, 'emp-recruit', ['taunt'])
  const trade = chooseStandardAction(blocked, 1)

  assert.equal(trade.type, 'attack')
  assert.equal(trade.target, taunt.instanceId)

  let position = state

  for (let index = 0; index < 2; index++) {
    const action = chooseStandardAction(position, 1)

    assert.equal(action.type, 'attack')
    assert.equal(action.target, 'hero')
    position = applyBattleAction(position, 1, action)
  }

  assert.equal(position.result.winner, 1)
})

test('AI는 공격받을 때 발동하는 효과가 있는 공개 정체불명 하수인으로도 공격한다', () => {
  const base = officialCardsById.get('principia-guardian-heracles')
  const custom = { ...base, id: 'test-unidentified-defender', effects: [
    { trigger: 'onAttackTargeted', type: 'buff', target: 'self', attack: 1 },
  ] }
  const state = enemyTurn('hero-moses', [custom])
  const attacker = addUnit(state, 1, base.id)

  attacker.cardId = custom.id
  state.players[1].mana = 0

  assert.deepEqual(chooseStandardAction(state, 1), { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
})

test('효과로 대기 중인 소환은 현재 턴보다 실제 선택권을 우선한다', () => {
  const state = enemyTurn('hero-pyeonggang')
  const placed = applyBattleAction(state, 1, { type: 'hero-power' })

  placed.active = 0
  assert.equal(decisionOwner(placed), 1)
  assert.equal(chooseStandardAction(placed, 0), undefined)

  const choice = chooseStandardAction(placed, 1)
  const resolved = applyBattleAction(placed, 1, choice)

  assert.equal(choice.type, 'place-summon')
  assert.equal(resolved.players[1].board[choice.slot].cardId, 'emp-recruit')
  assert.equal(decisionOwner(resolved), 0)
})

test('프리셋 덱으로 멀리건부터 마지막 행동까지 표준 AI가 대전을 완주한다', () => {
  for (const [index, deck] of decks.entries()) {
    const player = playableOfficialHeroes.some(hero => hero.id === deck.heroId) ? deck : decks[0]
    const pair = deck.playerPresetId ? [decks[0], deck] : [player, decks[(index + 1) % decks.length]]
    let state = createBattle(pair, { seed: 44 + index, deferOpponentChoices: true })

    for (const owner of [0, 1]) state = applyBattleAction(state, owner, chooseStandardAction(state, owner))
    for (let step = 0; step < 1500 && !state.result; step++) {
      const owner = decisionOwner(state)
      const action = chooseStandardAction(state, owner)

      assert.ok(action, deck.id)
      assert.notEqual(action.type, 'surrender')
      state = applyBattleAction(state, owner, action)
    }

    assert.ok(state.result, deck.id)
    assert.ok(state.history.some(entry => entry.kind === 'attack' && entry.owner === 1), deck.id)
  }
})
