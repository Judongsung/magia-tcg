import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { validValueModifier } from '../../src/game/cards/valueModifier.ts'
import { battleCardView } from '../../src/locales/battleAbility.ts'
import { getGameText } from '../../src/locales/index.ts'
import { selectedTargets } from '../../src/game/battle/resolution/multipleTargets.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, pass } from '../helpers/actions.mjs'

const EMBER = 'krapadila-undying-ember'
const ETERNAL_FLAME_POWER = 'krapadila-eternal-flame-power'
const BRAZIER = 'krapadila-open-brazier'
const BASTARD = 'krapadila-defiled-bastard'

function give(state, cardId, owner = 0) {
  const instanceId = state.nextInstanceId++
  state.players[owner].hand.push({ instanceId, cardId })

  return instanceId
}

function cast(state, cardId, target) {
  const owner = state.active
  const card = state.players[owner].hand.find(entry => entry.cardId === cardId)
  const action = legalBattleActions(state, owner).find(candidate =>
    candidate.instanceId === card.instanceId && Object.values(candidate.choices ?? {}).includes(target))
  assert.ok(action)

  return applyBattleAction(state, owner, action)
}

test('영원화염 운반자는 출전 전에 이번 턴에 불씨를 사용해야 속공을 얻는다', () => {
  const initial = scenario(EMBER)
  const target = addUnit(initial, 1, 'krapadila-dragon-god')
  const bearer = give(initial, 'krapadila-flame-bearer')
  const lit = cast(initial, EMBER, target.instanceId)
  const later = pass(pass(lit))
  later.players[0].mana = 3

  for (const [before, rush] of [[initial, false], [lit, true], [later, false]]) {
    const state = play(before, bearer)
    const unit = state.players[0].board[0]
    const attacks = legalBattleActions(state, 0).filter(a => a.type === 'attack' && a.attackerId === bearer)

    assert.equal(unit.tags.includes('rush'), rush)
    assert.deepEqual(attacks.map(a => a.target), rush ? [target.instanceId] : [])
    assert.equal(state.players[1].health, before.players[1].health)
  }
})

test('용린 방화사제는 불씨가 있을 때만 적 하나를 선택하고 내 패의 불씨 수만큼 피해를 준다', () => {
  const priest = 'krapadila-scale-priest'
  const state = scenario(priest)
  const enemy = addUnit(state, 1, 'krapadila-dragon-god')
  give(state, EMBER, 1)
  give(state, BASTARD)
  state.players[0].health -= 3
  state.players[0].stats.eternalFlamesCast = 5

  const empty = play(state)
  assert.ok(empty.players[0].board[0].tags.includes('taunt'))
  assert.equal(empty.players[0].health, state.players[0].health)
  assert.equal(empty.players[1].health, state.players[1].health)
  assert.equal(empty.players[1].board[0].health, enemy.health)
  assert.equal(empty.pendingChoice, null)

  give(state, EMBER)
  give(state, EMBER)
  const hit = cast(state, priest, enemy.instanceId)
  assert.equal(hit.players[1].board[0].health, enemy.health - 2)
  assert.equal(hit.players[1].health, state.players[1].health)
  assert.deepEqual(hit.players[0].hand, state.players[0].hand.slice(1))

  const face = cast(state, priest, 'hero')
  assert.equal(face.players[1].health, state.players[1].health - 2)
  assert.equal(face.players[1].board[0].health, enemy.health)
})

test('불꽃을 삼킨 용아병은 출전할 때 내 패의 불씨 수만큼 공격력을 얻고 이후에도 유지한다', () => {
  const eater = 'krapadila-flame-eater'
  const base = cardsById.get(eater).attack
  const state = scenario(eater)
  state.players[0].stats.eternalFlamesCast = 4
  assert.equal(play(state).players[0].board[0].attack, base)

  state.players[0].stats.eternalFlamesCast = 0
  state.players[0].health -= 3
  for (let i = 0; i < 3; i++) give(state, EMBER)
  const played = play(state)
  const unit = played.players[0].board[0]
  assert.ok(unit.tags.includes('charge'))
  assert.equal(unit.attack, base + 3)
  assert.equal(played.players[0].hand.length, 3)
  const healed = cast(played, EMBER, 'friendlyHero')
  assert.equal(healed.players[0].hand.length, 2)
  assert.equal(healed.players[0].board[0].attack, base + 3)
})

test('영겁화염의 대사제는 불씨를 2장 생성하고 누적 3회부터 적 하수인 전체에만 피해를 준다', () => {
  for (const uses of [2, 3, 4]) {
    const state = scenario('krapadila-high-priest')
    const ally = addUnit(state, 0, 'krapadila-ash-keeper')
    const enemies = [addUnit(state, 1, 'krapadila-ash-keeper'), addUnit(state, 1, 'krapadila-dragon-god')]
    state.players[0].stats.eternalFlamesCast = uses
    const next = play(state)

    assert.deepEqual(next.players[0].hand.map(c => c.cardId), [EMBER, EMBER])
    assert.equal(next.players[0].deck.length, state.players[0].deck.length)
    assert.equal(next.players[0].board[0].health, ally.health)
    assert.equal(next.players[1].health, state.players[1].health)
    enemies.forEach((unit, i) => assert.equal(next.players[1].board[i].health, unit.health - (uses >= 3 ? 2 : 0)))
  }
})

test('영원한 불의 권능은 기존 불씨와 다시 생성한 불씨의 피해와 표시만 누적해서 높인다', () => {
  const text = getGameText()
  const initial = scenario(EMBER)
  const target = addUnit(initial, 1, 'krapadila-dragon-god')
  const first = give(initial, ETERNAL_FLAME_POWER)
  const second = give(initial, ETERNAL_FLAME_POWER)
  const once = play(initial, first)
  const twice = play(once, second)

  assert.deepEqual(previewBattleAction(once, 0, once.randomState, { type: 'cast', instanceId: second }), twice)
  for (const [index, state] of [initial, once, twice].entries()) {
    const damage = index + 1
    const copy = battleCardView(state, 0, cardsById.get(EMBER), text).copy.text
    assert.ok(copy.includes(damage + ' 피해'))
    assert.match(copy, /3 회복/)
    const next = cast(state, EMBER, target.instanceId)
    assert.equal(next.players[1].board[0].health, target.health - damage)
    assert.equal(next.players[0].mana, 10 - index * 2 - 1)
    const generated = next.players[0].hand.find(entry => entry.cardId === EMBER)
    assert.notEqual(generated.instanceId, initial.players[0].hand[0].instanceId)
    assert.ok(!legalBattleActions(next, 0).some(action => action.instanceId === generated.instanceId))
    const again = cast(pass(pass(next)), EMBER, target.instanceId)
    assert.equal(again.players[1].board[0].health, target.health - damage * 2)
  }
  assert.match(text.cards[EMBER].text, /1 피해/)
})

test('영원한 불의 권능은 회복량, 다른 주문, 상대 불씨에 영향을 주지 않는다', () => {
  const initial = scenario(ETERNAL_FLAME_POWER)
  const ally = addUnit(initial, 0, 'emp-guard')
  initial.deferOpponentChoices = true
  initial.players[0].health = 20
  give(initial, EMBER)
  give(initial, EMBER, 1)
  give(initial, 'krapadila-kindling')
  const state = play(initial)
  const healed = cast(state, EMBER, 'friendlyHero')

  assert.equal(healed.players[0].health, 23)
  assert.ok(!healed.players[0].hand.some(card => card.cardId === EMBER))
  assert.equal(cast(state, 'krapadila-kindling', 'hero').players[1].health, state.players[1].health - 2)
  assert.match(battleCardView(state, 1, cardsById.get(EMBER), getGameText()).copy.text, /1 피해/)
  assert.equal(cast(pass(state), EMBER, ally.instanceId).players[0].board[0].health, ally.health - 1)
})

test('태그 보정과 공용 보정은 연결 피해를 분배하기 전에 각각 한 번만 적용한다', () => {
  const state = scenario(EMBER)
  const a = addUnit(state, 1, 'emp-guard')
  const b = addUnit(state, 1, 'emp-guard')
  a.links = [b.instanceId]
  b.links = [a.instanceId]
  const modifier = { value: 'effectDamage', side: 'friendly', amount: 1 }
  const tagged = { ...modifier, tag: 'undying-ember' }
  state.valueModifiers = [modifier, tagged].map(rule => ({ owner: 0, modifier: rule }))

  assert.ok(validValueModifier(tagged))
  assert.ok(!validValueModifier({ ...tagged, tag: ' ' }))
  assert.ok(!validValueModifier({ ...tagged, value: 'buffAttack' }))
  const [left, right] = cast(state, EMBER, a.instanceId).players[1].board
  assert.deepEqual([left.health, right.health], [a.health - 2, b.health - 1])
})

test('연소는 패에서 종류와 관계없이 원하는 만큼 버리고 이번 턴 마나만 최대 10까지 늘린다', () => {
  const state = scenario('krapadila-flame-awakening')
  const player = state.players[0]
  const source = player.hand[0]
  const actions = () => legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)
  player.mana = 0

  assert.equal(actions().length, 1)
  assert.equal(play(state).players[0].mana, 0)
  for (const id of [EMBER, EMBER, BASTARD, 'emp-guard', BRAZIER]) give(state, id)

  for (const mana of [0, 6, 9]) {
    player.maxMana = Math.max(1, mana)
    player.mana = mana
    const choices = actions()
    assert.equal(choices.length, 32)
    assert.deepEqual([...new Set(choices.map(action => selectedTargets('effects/0', action.choices).length))].sort(), [0, 1, 2, 3, 4, 5])
    for (const action of choices) {
      const selected = selectedTargets('effects/0', action.choices)
      const count = selected.length
      const next = applyBattleAction(state, 0, action).players[0]

      assert.deepEqual(next.hand, player.hand.filter(entry => entry !== source && !selected.includes(entry.instanceId)))

      assert.equal(next.mana, Math.min(10, mana + count))
      assert.equal(next.maxMana, player.maxMana)
      assert.equal(next.stats.cardsDiscarded ?? 0, count)
      assert.deepEqual(next.graveyard.map(card => card.instanceId), [source.instanceId, ...selected])
    }
  }
})

test('화로 개방은 영원한 불의 권능 사용 횟수에 따라 버린 불씨와 사생아 한 장당 1, 2, 3 피해를 더한다', () => {
  const text = getGameText()
  const card = cardsById.get(BRAZIER)
  let state = scenario(BRAZIER)
  const source = state.players[0].hand[0]

  const other = give(state, 'emp-guard')
  for (const id of [EMBER, EMBER, BASTARD]) give(state, id)
  for (const bonus of [0, 1, 2]) {
    if (bonus) state = play(state, give(state, ETERNAL_FLAME_POWER))
    const actions = legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)
    const view = battleCardView(state, 0, card, text)
    const opponent = battleCardView(state, 1, card, text)

    assert.equal(actions.length, 8)
    assert.ok(view.copy.textParts.some(part => part.cardId === EMBER))
    assert.match(view.copy.text, /1장마다 피해가 ‘꺼지지 않는 불씨’의 피해량만큼 증가/)
    for (const [side, expected] of [[view, 1 + bonus], [opponent, 1]]) {
      const { multiplier } = side.card.effects[1].resultRefs.amount
      assert.equal(typeof multiplier === 'number' ? multiplier : multiplier.base, expected)
    }
    for (const action of actions) {
      const count = selectedTargets('effects/0', action.choices).length
      const next = applyBattleAction(state, 0, action)

      assert.equal(next.players[1].health, state.players[1].health - 4 - count * (1 + bonus))
      assert.equal(next.players[0].hand.length, 4 - count)
      assert.ok(next.players[0].hand.some(entry => entry.instanceId === other))
      assert.equal(next.players[0].stats.cardsDiscarded ?? 0, count)
      assert.deepEqual(next.players[0].graveyard.slice(-1 - count).map(card => card.instanceId),
        [source.instanceId, ...selectedTargets('effects/0', action.choices)])
      assert.equal(next.players[0].mana, state.players[0].mana - 4)
      assert.deepEqual(previewBattleAction(state, 0, state.randomState, action), next)
    }
  }
  assert.equal(card.effects[1].resultRefs.amount.multiplier.base, 1)
})

test('화로 개방은 공용 피해 보정을 최종 타격에 한 번만 적용하고 다른 태그는 무시한다', () => {
  const initial = scenario(BRAZIER)
  const target = addUnit(initial, 1, 'krapadila-dragon-god')
  target.health = target.maxHealth = 12
  const state = play(initial, give(initial, ETERNAL_FLAME_POWER))
  const modifier = { value: 'effectDamage', side: 'friendly', amount: 1 }

  give(state, EMBER)
  give(state, BASTARD)
  state.valueModifiers.push({ owner: 0, modifier }, { owner: 0, modifier: { ...modifier, tag: 'machine' } })
  const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === state.players[0].hand[0].instanceId
    && candidate.choices['effects/1'] === target.instanceId && selectedTargets('effects/0', candidate.choices).length === 2)

  assert.ok(action)
  const view = battleCardView(state, 0, cardsById.get(BRAZIER), getGameText())
  assert.equal(view.card.effects[1].resultRefs.amount.multiplier, 2)
  assert.match(view.copy.text, /계산한 피해량에 1만큼/)
  assert.equal(applyBattleAction(state, 0, action).players[1].board[0].health, target.health - 9)
})
