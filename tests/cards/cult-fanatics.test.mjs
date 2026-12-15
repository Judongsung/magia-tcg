import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { canChooseUnit } from '../../src/game/battle/board/board.ts'
import { hasActiveTaunt } from '../../src/game/battle/board/concealment.ts'
import { markUnitForDeath, collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { selectedTargets } from '../../src/game/battle/resolution/multipleTargets.ts'
import { validDefinitionEffects } from '../../src/game/cards/validateEffect.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { pass, play, plays } from '../helpers/actions.mjs'

const PREACHER = 'cult-ascetic-preacher'
const PILGRIM = 'cult-pilgrim-of-pain'
const FESTIVAL = 'cult-frenzied-festival'
const GOD = 'cult-false-god'
const FANATIC = 'cult-fanatic'
const AGITATOR = 'cult-agitator'

function card(state, cardId) {
  return { cardId, instanceId: state.nextInstanceId++ }
}

function summonChoices(state, slot = 0) {
  return plays(state).filter(action => action.slot === slot && action.instanceId === state.players[0].hand[0].instanceId)
}

test('고행 전도사는 대상이 있어도 생략하거나 아군 또는 적 하나를 선택하며 순례자는 피격마다 강화된다', () => {
  const start = play(scenario(PILGRIM))
  const pilgrim = start.players[0].board[0]
  assert.ok(hasActiveTaunt(pilgrim))
  assert.deepEqual([pilgrim.attack, pilgrim.health], [2, 7])
  const enemy = addUnit(start, 1, 'emp-guard')
  start.players[0].hand.push(card(start, PREACHER), card(start, PREACHER))
  const choices = summonChoices(start, 1)
  const targets = action => selectedTargets('effects/0', action.choices)

  assert.deepEqual(choices.map(targets), [[pilgrim.instanceId], [enemy.instanceId], []])
  assert.equal(applyBattleAction(start, 0, choices[2]).players[0].board[0].health, 7)
  assert.equal(applyBattleAction(start, 0, choices[1]).players[1].board[0].health, enemy.health - 1)
  const once = applyBattleAction(start, 0, choices[0])
  const twice = applyBattleAction(once, 0, summonChoices(once, 2).find(a => targets(a)[0] === pilgrim.instanceId))
  assert.deepEqual([twice.players[0].board[0].attack, twice.players[0].board[0].health], [6, 5])
  assert.equal(play(scenario(PREACHER)).players[0].board[0].health, 2)
})

test('선동꾼이 섞은 광신도는 각각 별개이며 연속으로 뽑아도 다음 카드를 뽑는다', () => {
  const start = scenario(AGITATOR)
  start.players[0].deck = []
  const next = play(start)
  const { deck } = next.players[0]
  assert.deepEqual(deck.map(entry => entry.cardId), [FANATIC, FANATIC, FANATIC])
  assert.equal(new Set(deck.map(entry => entry.instanceId)).size, 3)
  deck.unshift(card(next, PILGRIM))
  const player = pass(pass(next)).players[0]

  assert.deepEqual(player.hand.map(entry => entry.cardId), [FANATIC, FANATIC, FANATIC, PILGRIM])
  assert.equal(player.fatigue, 0)
})

function temporaryDrawBattle() {
  const spell = { id: 'test-temporary-draw', faction: 'cult', type: 'spell', cost: 1, tags: [],
    effects: [{ trigger: 'onPlay', type: 'draw', amount: 3, discardAtTurnEnd: true }] }

  return scenario(spell.id, undefined, [spell])
}

test('광란의 축제는 빈 덱에서도 광신도 세 장을 생성하고 사용하지 않은 사본만 버린다', () => {
  const start = scenario(FESTIVAL)
  start.players[0].deck = []
  const next = play(start)
  const { hand, fatigue } = next.players[0]

  assert.equal(fatigue, 0)
  assert.deepEqual(hand.map(entry => entry.cardId), [FANATIC, FANATIC, FANATIC])
  assert.ok(hand.every(entry => entry.discardAtTurnEnd))
  const end = pass(play(next, hand[1].instanceId)).players[0]
  assert.equal(end.board[0].instanceId, hand[1].instanceId)
  assert.equal(end.stats.cardsDiscarded, 2)
  assert.equal(end.hand.length, 0)
})

test('턴 종료 버리기는 직접 뽑은 카드 중 패에 남은 사본만 버리고 광신도의 추가 드로우를 보존한다', () => {
  const start = temporaryDrawBattle()
  const player = start.players[0]
  const original = card(start, PILGRIM)
  const extra = card(start, PILGRIM)
  const drawn = card(start, PILGRIM)
  const used = card(start, AGITATOR)
  const fanatic = card(start, FANATIC)
  player.hand.push(original)
  player.deck = [extra, drawn, used, fanatic]
  const next = play(start)
  assert.deepEqual(next.players[0].hand.map(entry => entry.instanceId),
    [original, fanatic, used, drawn, extra].map(entry => entry.instanceId))
  const after = pass(play(next, used.instanceId)).players[0]

  assert.deepEqual(after.hand, [original, extra])
  assert.equal(after.board[0].instanceId, used.instanceId)
  assert.deepEqual(after.graveyard.slice(-2), [fanatic, drawn])
})

test('턴 종료 버리기 드로우는 패 초과로 탄 광신도의 드로우를 발동하지 않고 빈 덱의 탈진도 처리한다', () => {
  const start = temporaryDrawBattle()
  const player = start.players[0]
  player.hand.push(...Array.from({ length: 9 }, () => card(start, PILGRIM)))
  player.deck = [card(start, FANATIC), card(start, PILGRIM)]
  const next = play(start)

  assert.equal(next.players[0].fatigue, 1)
  assert.equal(next.players[0].hand.length, 10)
  assert.equal(next.players[0].graveyard.at(-1).cardId, FANATIC)
  assert.deepEqual(pass(next).players[0].hand, player.hand.slice(1))
})

test('거짓된 신은 패를 버리지 않아도 마나를 모두 쓰며 버린 사본 수만큼 서로 다른 키워드를 얻는다', () => {
  const start = scenario(GOD)
  const player = start.players[0]
  player.mana = 6
  player.hand.push(...Array.from({ length: 3 }, () => card(start, FANATIC)))
  const actions = summonChoices(start)
  assert.equal(actions.length, 8)

  for (const action of actions) {
    const ids = selectedTargets('effects/1', action.choices)
    const next = applyBattleAction(start, 0, action)
    const { board, mana, hand, graveyard } = next.players[0]
    const god = board[0]

    assert.deepEqual(previewBattleAction(start, 0, start.randomState, action), next)
    assert.deepEqual([mana, god.attack, god.health], [0, 4, 5])
    assert.deepEqual(graveyard.map(entry => entry.instanceId), ids)
    assert.equal(hand.length, 3 - ids.length)
    assert.equal(new Set(god.permanentTags).size, ids.length)
    if (!ids.length) assert.equal(next.randomState, start.randomState)
  }
  const empty = scenario(GOD)
  empty.players[0].mana = 1
  assert.equal(summonChoices(empty).length, 0)
  empty.players[0].mana = 2
  const god = play(empty).players[0].board[0]
  assert.deepEqual([god.attack, god.health], [0, 1])
})

test('거짓된 신은 속공과 돌진을 함께 얻고 면역, 정체불명, 퇴장이 실제 전투에 적용된다', () => {
  const start = scenario(GOD)
  const pool = ['rush', 'charge', 'shield', 'taunt', 'lifesteal', 'stealth', 'exileOnDeath', 'cleave', 'overwhelm', 'immune', 'unidentified']
  start.players[0].hand.push(...Array.from({ length: 9 }, () => card(start, FANATIC)))
  const [action] = summonChoices(start)
  const found = new Set()
  for (let seed = 1; seed <= 32; seed++) {
    start.randomState = seed * 104729
    const next = applyBattleAction(start, 0, action)
    const unit = next.players[0].board[0]
    const tags = unit.permanentTags
    assert.equal(new Set(tags).size, 9)
    for (const tag of tags) found.add(tag)
    assert.equal(canChooseUnit(unit), !tags.includes('immune'))
    assert.equal(unit.concealedCost, tags.includes('unidentified') ? 2 : undefined)
    assert.equal(hasActiveTaunt(unit), tags.includes('taunt') && !tags.includes('unidentified'))
    if (tags.includes('rush') && tags.includes('charge')) {
      const attack = legalBattleActions(next, 0).find(a => a.type === 'attack' && a.attackerId === unit.instanceId)
      assert.ok(attack)
      assert.equal(applyBattleAction(next, 0, attack).players[0].board[0].concealedCost, undefined)
    }
    markUnitForDeath(unit)
    collectDeaths(next)
    assert.equal(next.players[0].exile.some(entry => entry.instanceId === unit.instanceId), tags.includes('exileOnDeath'))
  }
  assert.deepEqual(found, new Set(pool))
})

test('공방은 빈 키워드 후보나 중복, 잘못된 키워드 및 턴 종료 버리기 설정을 거부한다', () => {
  const rule = { trigger: 'onPlay', type: 'grantRandomTags', target: 'self', amount: 2 }
  const valid = tagPool => validDefinitionEffects([{ ...rule, tagPool }], 'effects')
  assert.equal(valid(['immune', 'unidentified']), true)
  for (const pool of [[], ['charge', 'charge'], ['unknown'], null]) assert.equal(valid(pool), false)
  assert.equal(validDefinitionEffects([{ trigger: 'onPlay', type: 'draw', amount: 1, discardAtTurnEnd: 1 }], 'effects'), false)
  for (const effect of [{ type: 'createCard', cardId: FANATIC, zone: 'deck', amount: 3 },
    { type: 'moveCard', target: 'chosenFriendlyGraveyardCard', to: 'deck' }]) {
    assert.equal(validDefinitionEffects([{ trigger: 'onPlay', ...effect, discardAtTurnEnd: true }], 'effects'), false)
  }
})
