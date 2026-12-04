import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById, registerBattleCards } from '../src/data/cards/index.ts'
import { EFFECT, TRIGGER } from '../src/constants/cards/effects.ts'
import { createCardDraft, draftCardDefinition } from '../src/data/workshop/cardDraft.ts'
import { validDraftEffects } from '../src/data/workshop/effects/effectValidation.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { revealUnit } from '../src/game/battle/board/concealment.ts'
import { applyBattleAction, legalBattleActions } from '../src/game/battle/index.ts'
import { planningPosition } from '../src/game/ai/planning.ts'
import { addUnit, scenario } from './scenario.mjs'

function makeUnit(rule) {
  const abilities = rule ? [{ id: 'reaction', kind: 'triggered', rule: { ...rule, trigger: 'onAttackTargeted' } }] : []

  assert.ok(validDraftEffects(abilities, 'unit'))

  return draftCardDefinition({ ...createCardDraft(), cost: 2, attack: 3, health: 5, tags: ['unidentified'], abilities })
}

function place(state, owner, card) {
  placeUnit(state, owner, 0, { instanceId: state.nextInstanceId++, cardId: card.id })

  return state.players[owner].board[0]
}

const UNLEASHED_YOKAI_ID = 'principia-unleashed-yokai'

function assertYokaiStats(before, after, fights, damage) {
  const growth = cardsById.get(UNLEASHED_YOKAI_ID).effects.find(effect =>
    effect.trigger === TRIGGER.COMBAT_SURVIVED && effect.type === EFFECT.BUFF)

  assert.deepEqual([after.attack, after.health, after.maxHealth], [
    before.attack + growth.attack * fights,
    before.health - damage + growth.health * fights,
    before.maxHealth + growth.health * fights,
  ])
}

test('해방된 요괴는 공개 뒤에만 도발이 적용되고 방어할 때마다 생존 강화를 얻는다', () => {
  let state = scenario('emp-recruit')
  const defender = place(state, 1, { id: UNLEASHED_YOKAI_ID })
  const first = addUnit(state, 0, 'emp-recruit')
  const second = addUnit(state, 0, 'emp-recruit')
  const other = addUnit(state, 1, 'emp-recruit')
  const targets = (position, attacker) => legalBattleActions(position, 0)
    .filter(action => action.type === 'attack' && action.attackerId === attacker.instanceId)
    .map(action => action.target)

  assert.deepEqual(targets(state, first), [defender.instanceId, other.instanceId, 'hero'])
  state = applyBattleAction(state, 0, { type: 'attack', attackerId: first.instanceId, target: defender.instanceId })
  const revealed = state.players[1].board[0]

  assert.equal(revealed.concealedCost, undefined)
  assertYokaiStats(defender, revealed, 1, first.attack)
  assert.deepEqual(targets(state, second), [defender.instanceId])
  state = applyBattleAction(state, 0, { type: 'attack', attackerId: second.instanceId, target: defender.instanceId })
  const grown = state.players[1].board[0]

  assertYokaiStats(defender, grown, 2, first.attack + second.attack)
})

test('해방된 요괴는 직접 공격할 때 하수인 전투에서 생존하면 강화되고 영웅 공격은 정체만 공개한다', () => {
  const state = scenario('emp-recruit')
  const attacker = place(state, 0, { id: UNLEASHED_YOKAI_ID })
  const enemy = addUnit(state, 1, 'emp-recruit')

  attacker.summonedTurn = 0

  const heroAttack = applyBattleAction(state, 0, { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
  const afterHeroAttack = heroAttack.players[0].board[0]

  assert.equal(afterHeroAttack.concealedCost, undefined)
  assertYokaiStats(attacker, afterHeroAttack, 0, 0)

  const combat = { type: 'attack', attackerId: attacker.instanceId, target: enemy.instanceId }
  const afterCombat = applyBattleAction(state, 0, combat).players[0].board[0]

  assert.equal(afterCombat.concealedCost, undefined)
  assertYokaiStats(attacker, afterCombat, 1, enemy.attack)
})

test('마나 흡수기와 인피의 금서는 정체가 공개된 뒤에만 공격을 강제한다', () => {
  for (const id of ['principia-mana-absorber', 'principia-infi-forbidden-tome']) {
    const state = scenario('emp-recruit')
    const defender = place(state, 1, { id })
    const attacker = addUnit(state, 0, 'emp-recruit')
    const other = addUnit(state, 1, 'emp-recruit')
    const targets = () => legalBattleActions(state, 0)
      .filter(action => action.type === 'attack' && action.attackerId === attacker.instanceId)
      .map(action => action.target)

    assert.deepEqual(targets(), [defender.instanceId, other.instanceId, 'hero'])
    revealUnit(state, 1, defender)
    assert.deepEqual(targets(), [defender.instanceId])
  }
})

test('해방된 요괴는 방어 중 치명 피해를 받으면 강화 없이 사망한다', () => {
  const state = scenario('emp-recruit')
  const defender = place(state, 1, { id: UNLEASHED_YOKAI_ID })
  const attacker = addUnit(state, 0, 'emp-recruit')

  attacker.attack = defender.health

  const lethal = applyBattleAction(state, 0, { type: 'attack', attackerId: attacker.instanceId, target: defender.instanceId })

  assert.equal(lethal.players[1].board[0], null)
  assert.equal(lethal.players[1].graveyard.at(-1).cardId, UNLEASHED_YOKAI_ID)
})

test('지정·광역·무작위 주문 피해로 생존하면 계속 가리고, 치명 피해로 죽으면 정체가 기록된다', t => {
  const unit = makeUnit()
  const spells = ['chosenEnemyUnit', 'allEnemyUnits', 'randomEnemyUnit'].map(target =>
    ({ ...createCardDraft(), type: 'spell', effects: [{ trigger: 'onPlay', type: 'damage', target, amount: 1 }] }))

  t.after(registerBattleCards([unit, ...spells]))
  for (const spell of spells) {
    for (const lethal of [false, true]) {
      const state = scenario(spell.id)
      const enemy = place(state, 1, unit)

      if (lethal) enemy.health = 1

      const play = legalBattleActions(state, 0).find(action => action.type === 'cast')
      const next = applyBattleAction(state, 0, play)
      const history = next.history.slice(state.history.length)
      const damage = history.find(entry => entry.kind === 'unitDamage')

      assert.equal(damage.concealedCost, 2)
      assert.equal(damage.targets[0].concealedCost, 2)
      assert.equal(history.filter(entry => entry.kind === 'reveal').length, Number(lethal))
      if (lethal) {
        assert.deepEqual(history.slice(-2).map(entry => entry.kind), ['reveal', 'death'])
        assert.equal(next.players[1].graveyard.at(-1).cardId, unit.id)
      } else {
        assert.equal(next.players[1].board[0].health, 4)
        assert.equal(next.players[1].board[0].concealedCost, 2)
      }
    }
  }
})

test('공격을 확정하면 양쪽 정체를 먼저 공개하고 반응으로 공격자가 죽으면 전투 피해를 생략한다', t => {
  const trap = makeUnit({ type: 'damage', target: 'eventSourceUnit', amount: 5 })
  const other = makeUnit()
  const state = scenario('emp-recruit')

  t.after(registerBattleCards([trap, other]))
  const attacker = place(state, 0, other)
  const defender = place(state, 1, trap)

  attacker.summonedTurn = 0

  const action = legalBattleActions(state, 0).find(action => action.type === 'attack' && action.target === defender.instanceId)

  assert.equal(attacker.concealedCost, 2)
  assert.equal(defender.concealedCost, 2)

  const next = applyBattleAction(state, 0, action)
  const history = next.history.slice(state.history.length)

  assert.deepEqual(history.map(entry => entry.kind), ['reveal', 'reveal', 'attack', 'unitDamage', 'death'])
  assert.equal(next.players[0].board[0], null)
  assert.equal(next.players[1].board[0].health, 5)
  assert.equal(next.players[1].board[0].concealedCost, undefined)
})

test('비공개 하수인이 영웅을 공격해도 공개되고, AI 모의 전장에는 상대의 실제 판정이 남지 않는다', t => {
  const unit = makeUnit()
  const state = scenario('emp-recruit')

  t.after(registerBattleCards([unit]))
  const attacker = place(state, 0, unit)

  attacker.summonedTurn = 0
  assert.equal(planningPosition(state, 0).view.players[0].board[0].cardId, unit.id)

  const masked = planningPosition(state, 1).view.players[0].board[0]

  assert.notEqual(masked.cardId, unit.id)
  assert.equal(masked.health, unit.cost)
  assert.equal(masked.attack, unit.cost)

  const next = applyBattleAction(state, 0, { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })

  assert.equal(next.players[0].board[0].concealedCost, undefined)
  assert.equal(next.players[1].health, state.players[1].health - unit.attack)
})

test('공격 대상이 된 조종자의 선택이 끝날 때까지 피해를 보류하고 대상 이탈 후 공격을 소모한다', t => {
  const trap = makeUnit({ type: 'moveCard', target: 'chosenFriendlyUnit', targetKey: 'return', to: 'hand' })
  const state = scenario('emp-recruit')

  t.after(registerBattleCards([trap]))
  state.deferOpponentChoices = true

  const defender = place(state, 1, trap)
  const attacker = addUnit(state, 0, 'emp-recruit')
  const pending = applyBattleAction(state, 0, { type: 'attack', attackerId: attacker.instanceId, target: defender.instanceId })

  assert.equal(pending.pendingChoice.owner, 1)
  assert.equal(pending.players[1].board[0].concealedCost, undefined)
  assert.equal(pending.players[1].board[0].health, trap.health)

  const next = applyBattleAction(pending, 1, legalBattleActions(pending, 1)[0])

  assert.equal(next.players[1].board[0], null)
  assert.ok(next.players[1].hand.some(card => card.instanceId === defender.instanceId))
  assert.equal(next.players[0].board[0].attacked, true)
  assert.equal(next.players[0].board[0].health, attacker.health)
})
