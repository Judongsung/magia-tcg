import assert from 'node:assert/strict'
import test from 'node:test'
import { FEATURE_NAMES, positionFeatures } from '../../src/game/ai/learning/features.ts'
import { cardFeatures } from '../../src/game/ai/learning/cardFeatures.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function features(state, owner = 0) {
  const vector = positionFeatures(state, owner)

  assert.equal(vector.length, FEATURE_NAMES.length)
  assert.ok(vector.every(Number.isFinite))

  return Object.fromEntries(FEATURE_NAMES.map((key, index) => [key, vector[index]]))
}

test('특징의 순서와 크기는 일정하고 추출 전후에 원본 전투 상태가 같다', () => {
  const state = scenario('cult-false-god')
  const unit = addUnit(state, 0, 'emp-guard', ['taunt'])
  const enemy = addUnit(state, 1, 'emp-recruit')
  unit.links = [enemy.instanceId]
  enemy.links = [unit.instanceId]
  const original = structuredClone(state)
  const own = features(state)
  const other = features(state, 1)

  assert.equal(FEATURE_NAMES.length, 355)
  assert.equal(new Set(FEATURE_NAMES).size, FEATURE_NAMES.length)
  assert.equal(own['own.active'], 1)
  assert.equal(other['own.active'], 0)
  assert.equal(own['own.slot.0.taunt'], 1)
  assert.equal(other['enemy.slot.5.taunt'], 1)
  assert.equal(own['own.slot.0.enemyLinks'], 1)
  assert.equal(other['own.slot.5.enemyLinks'], 1)
  assert.equal(other['own.slot.0.occupied'], 0)
  assert.deepEqual(state, original)
})

test('상대의 패와 덱, 비공개 하수인, 양쪽 덱 순서, 난수와 기록은 특징으로 유출되지 않는다', () => {
  const state = scenario('cult-curse')
  const unit = addUnit(state, 1, 'emp-guard', ['taunt'])
  unit.concealedCost = 2
  const original = features(state)
  const [own, enemy] = state.players

  state.seed++
  state.randomState++
  state.history = []
  own.deck.reverse()
  own.hand[0].instanceId = state.nextInstanceId++
  enemy.deck.reverse()
  for (const card of [...enemy.hand, ...enemy.deck]) card.cardId = 'cult-special-offering'
  unit.cardId = 'cult-false-god'
  unit.attack = 30
  unit.health = 1
  unit.tags = ['stealth', 'immune']
  assert.deepEqual(features(state), original)
  assert.equal(original['enemy.hand.discardReward'], 0)

  own.opponentHandRevealed = true
  assert.equal(features(state)['enemy.hand.discardReward'], enemy.hand.length)
  delete unit.concealedCost
  assert.equal(features(state)['enemy.slot.0.attack'], 30)
})

test('현재 비용, 버리기 보상과 실제 사용 가능한 카드 수를 구분한다', () => {
  const state = scenario('cult-offering')
  const player = state.players[0]
  const reward = { cardId: 'cult-special-offering', instanceId: state.nextInstanceId++, discardAtTurnEnd: true }
  player.hand.push(reward)
  player.mana = 3
  const initial = features(state)

  assert.equal(initial['own.hand.discardReward'], 1)
  assert.equal(initial['own.hand.discard'], 1)
  assert.equal(initial['own.hand.temporary'], 1)
  assert.equal(initial['own.playableCards'], 1)
  reward.costAdjustment = -2
  const reduced = features(state)
  assert.equal(reduced['own.hand.cost.3'], 2)
  assert.equal(reduced['own.hand.cost.5'], 0)
  assert.equal(reduced['own.playableCards'], 1)
  player.hand.pop()
  assert.equal(features(state)['own.playableCards'], 0)
})

test('같은 ID의 공방 정의를 분리하고 중첩 선택지의 효과를 추출한다', () => {
  const base = { id: 'custom', effects: [] }
  const custom = { ...base, effects: [{ type: 'chooseOne', options: [{ effects: [
    { type: 'searchCard', fromZones: ['graveyard', 'exile'] },
    { type: 'moveCard', target: 'chosenFriendlyHandCard', to: 'graveyard' },
  ] }] }] }

  assert.equal(cardFeatures(base).discard, false)
  assert.equal(cardFeatures(custom).discard, true)
  assert.equal(cardFeatures(custom).graveyard, true)
  assert.equal(cardFeatures(custom).exile, true)
  assert.equal(cardFeatures(base).exile, false)
})
