import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { DAMAGE_KIND } from '../../src/constants/battle/mechanics.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { BATTLE_ACTION, BATTLE_RULES, HERO_TARGET } from '../../src/constants/battle/rules.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { findHero, registerTestHero } from '../../src/game/heroes/registry.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { chooseStandardAction } from '../../src/game/ai/strategies/standard.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { pass, place, play } from '../helpers/actions.mjs'

const hanna = decks.find(deck => deck.id === 'hellfire-hanna')
const pair = [decks[0], hanna]

const COMMOTION = 'tower-trickster-commotion'

test('트릭스터의 대소동은 복귀 예정인 적 하수인이 없어도 2마나로 한 장만 뽑는다', () => {
  const state = scenario(COMMOTION)
  const [me, enemy] = state.players
  me.mana = 2
  me.exile.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++, returnTurn: state.turn + 2 })
  enemy.exile.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++ })

  const next = play(state)

  assert.equal(next.players[0].mana, 0)
  assert.deepEqual(next.players[0].hand, [me.deck.at(-1)])
  assert.deepEqual(next.players[0].exile, me.exile)
  assert.deepEqual(next.players[1].exile, enemy.exile)
  assert.equal(next.pendingSummon, null)
  assert.ok(next.players[1].board.every(unit => !unit))
})

test('대소동은 먼저 한 장 뽑고 적 하수인별 복귀를 2턴 늦춘 뒤 그 수만큼 소동 토끼를 소환한다', () => {
  const state = scenario(COMMOTION)
  const [me, enemy] = state.players
  for (const delay of [1, 3]) {
    enemy.exile.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++, returnTurn: state.turn + delay })
  }
  enemy.exile.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })
  const pending = play(state)

  assert.deepEqual(pending.players[0].hand, [me.deck.at(-1)])
  assert.deepEqual(pending.players[1].exile.map(card => card.returnTurn), [state.turn + 3, state.turn + 5, undefined])
  assert.equal(pending.pendingSummon.controller, 0)
  assert.equal(pending.pendingSummon.boardOwner, 1)
  assert.equal(pending.pendingSummon.remaining, 2)

  const placed = place(place(pending, 1), 2)
  assert.equal(placed.pendingSummon, null)
  assert.deepEqual(placed.players[1].board.filter(Boolean).map(unit => unit.cardId), Array(2).fill('tower-trickster-rabbit'))
  const first = pass(placed)
  assert.equal(first.players[1].exile.length, 3)
  const second = pass(pass(first))
  assert.deepEqual(second.players[1].exile, pending.players[1].exile.slice(1))
  const third = pass(pass(second))
  assert.deepEqual(third.players[1].exile, enemy.exile.slice(2))
})

test('대소동은 적 전장의 빈칸과 무관하게 복귀를 누적 지연하고 소환은 빈칸만큼만 한다', () => {
  const state = scenario(COMMOTION)
  const [me, enemy] = state.players
  const another = { cardId: COMMOTION, instanceId: state.nextInstanceId++ }
  me.hand.push(another)
  for (let i = 0; i < 2; i++) {
    enemy.exile.push({ cardId: 'emp-guard', instanceId: state.nextInstanceId++, returnTurn: state.turn + 1 })
  }
  while (enemy.board.filter(unit => !unit).length > 1) addUnit(state, 1, 'emp-recruit')

  const first = place(play(state), enemy.board.indexOf(null))
  assert.equal(first.pendingSummon, null)
  assert.equal(first.players[1].board.filter(unit => unit?.cardId === 'tower-trickster-rabbit').length, 1)
  const second = play(first, another.instanceId)
  assert.equal(second.pendingSummon, null)
  assert.equal(second.players[0].hand.length, 2)
  assert.deepEqual(second.players[1].exile.map(card => card.returnTurn), [state.turn + 5, state.turn + 5])
})

for (const spell of ['hanna-cell-exchange', 'hanna-grand-disappearance']) {
  test(`${spell} 사용 시 적의 죽음 효과를 한 번 발동시키고 유폐하며 아군을 회수한다`, () => {
    const state = scenario(spell)
    const victim = addUnit(state, 1, 'bloodline-coffin-keeper')
    const ally = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
    state.players[0].exile.push(ally)

    const pending = play(state)
    const choice = legalBattleActions(pending, 0).find(action => action.type === BATTLE_ACTION.SELECT_EFFECT
      && Object.values(action.choices).includes(ally.instanceId))

    assert.ok(choice)

    const selected = applyBattleAction(pending, 0, choice)
    const result = spell === 'hanna-grand-disappearance' ? place(selected, 0) : selected
    const [player, enemy] = result.players
    const events = result.history.filter(event => event.kind === BATTLE_EVENT.DEATH || event.kind === BATTLE_EVENT.EXILE)

    assert.deepEqual(events.map(event => event.kind), [BATTLE_EVENT.DEATH, BATTLE_EVENT.EXILE])
    assert.deepEqual(enemy.exile.map(card => card.instanceId), [victim.instanceId])
    assert.equal(enemy.graveyard.length, 0)
    assert.deepEqual(enemy.board.filter(Boolean).map(unit => unit.cardId), ['bloodline-rose-familiar', 'bloodline-rose-familiar'])
    assert.equal(player.stats[STAT.KILLS], 1)
    assert.equal(player.stats[STAT.EXILES], 1)
    assert.equal(player.exile.length, 0)
    assert.equal((spell === 'hanna-grand-disappearance' ? player.board[0] : player.hand[0]).instanceId, ally.instanceId)
  })
}

test('용신 크라파딜라는 일반 유폐 시 화신을 소환하지 않고 파괴 후 유폐 시 1장만 소환한다', () => {
  for (const spell of ['neutral-rift', 'hanna-cell-exchange', 'hanna-grand-disappearance']) {
    const state = scenario(spell)
    const dragon = addUnit(state, 1, 'krapadila-dragon-god')
    const enemy = play(state).players[1]
    const expected = spell === 'neutral-rift' ? [] : ['krapadila-rekindled-avatar']

    assert.deepEqual(enemy.exile.map(card => card.instanceId), [dragon.instanceId], spell)
    assert.deepEqual(enemy.board.filter(Boolean).map(unit => unit.cardId), expected, spell)
  }
})

test('파괴 후 유폐와 퇴장이 겹쳐도 유폐 효과와 통계는 한 번만 적용된다', () => {
  const state = scenario('hanna-cell-exchange')
  const entry = { cardId: 'hanna-backstage-double', instanceId: state.nextInstanceId++ }
  placeUnit(state, 1, 0, entry)
  state.players[1].hand = [{ cardId: 'bloodline-coffin-keeper', instanceId: state.nextInstanceId++ }]

  const result = play(state)
  const [player, enemy] = result.players

  assert.deepEqual(enemy.exile.map(card => card.instanceId), [entry.instanceId])
  assert.equal(enemy.hand[0].costAdjustment, -1)
  assert.equal(player.stats[STAT.EXILES], 1)
  assert.equal(enemy.stats[STAT.EXILES] ?? 0, 0)
})

test('파괴 후 유폐는 장비로 살아남은 하수인을 유폐하지 않는다', () => {
  const state = scenario('hanna-cell-exchange')
  const unit = addUnit(state, 1, 'principia-engineer-heart-spark')
  unit.equipment = [{ cardId: 'principia-engineer-heart-jacket', instanceId: state.nextInstanceId++ }]

  const result = play(state)
  const enemy = result.players[1]

  assert.equal(enemy.board[0].health, 1)
  assert.equal(enemy.board[0].lastDamagedBy, undefined)
  assert.equal(enemy.exile.length, 0)
  assert.deepEqual(enemy.graveyard.map(card => card.cardId), ['principia-engineer-heart-jacket'])
})

for (const [spell, destroyed] of [['neutral-rift', false], ['hanna-grand-disappearance', true]]) {
  test(`${spell}로 유폐된 나탈리아는 파괴된 경우에만 핏빛 재초대장을 생성한다`, () => {
    const state = scenario(spell)
    const unit = addUnit(state, 1, 'bloodline-natalia')
    state.players[1].hand = []

    const result = play(state)
    const enemy = result.players[1]

    assert.equal(enemy.graveyard.length, 0)
    assert.deepEqual(enemy.exile.map(card => card.instanceId), [unit.instanceId])
    assert.deepEqual(enemy.hand.map(card => card.cardId), destroyed ? ['bloodline-reinvitation'] : [])
    assert.equal(result.history.filter(event => event.kind === BATTLE_EVENT.DEATH).length, Number(destroyed))
    assert.equal(result.players[0].stats[STAT.EXILES], 1)
  })
}

function choose(position, target) {
  const owner = position.pendingChoice.owner
  const action = legalBattleActions(position, owner).find(candidate => candidate.type === BATTLE_ACTION.SELECT_EFFECT
    && Object.values(candidate.choices).includes(target.instanceId))

  assert.ok(action)

  return applyBattleAction(position, owner, action)
}

test('대역은 자신과 상대 대역 중 어느 쪽이 임시 유폐해도 자동 복귀할 때 등장을 생략한다', () => {
  const state = scenario('hanna-doomed-standin')
  const mine = state.players[0].hand[0]
  const theirs = addUnit(state, 1, mine.cardId)
  addUnit(state, 1, 'emp-recruit')
  state.deferOpponentChoices = true

  const exiled = choose(play(state), theirs)
  const allyTurn = pass(pass(exiled))
  assert.equal(allyTurn.pendingChoice, null)
  assert.equal(allyTurn.players[0].board[0].instanceId, mine.instanceId)

  const enemyTurn = pass(allyTurn)
  assert.equal(enemyTurn.pendingChoice, null)
  assert.equal(enemyTurn.players[1].board[0].instanceId, theirs.instanceId)
  assert.ok(enemyTurn.players.every(player => !player.exile.length))
})

test('대역이 자신을 임시 유폐한 뒤 다른 카드로 일찍 돌아오면 등장 효과가 발동한다', () => {
  const state = scenario('hanna-doomed-standin')
  const standin = state.players[0].hand[0]
  const first = addUnit(state, 1, 'emp-recruit')
  const second = addUnit(state, 1, 'emp-guard')
  state.players[0].hand.push({ cardId: 'hanna-stage-door', instanceId: state.nextInstanceId++ })

  const exiled = choose(play(state), first)
  const early = place(choose(play(exiled), standin), 1)
  const done = choose(early, second)

  assert.deepEqual(done.players[1].exile.map(entry => entry.instanceId), [first.instanceId, second.instanceId])
  assert.equal(done.players[0].exile[0].lastSlot, 1)
})

test('임시 유폐에서 돌아온 2인조 나그네는 등장만 한 번 발동하고 배치 후 턴 시작을 마친다', () => {
  const state = scenario('hanna-vanishing-trick')
  const duo = addUnit(state, 1, 'emp-nagne-duo')
  state.deferOpponentChoices = true

  const before = pass(pass(play(state)))
  const pending = pass(before)
  const enemy = pending.players[1]

  assert.equal(enemy.board[0].instanceId, duo.instanceId)
  assert.ok(enemy.board[0].summonedTurn < pending.turn)
  assert.equal(pending.pendingSummon.cardId, 'emp-nagne')
  assert.equal(enemy.hand.length, before.players[1].hand.length)

  const done = place(pending, 2)
  assert.equal(done.pendingSummon, null)
  assert.equal(done.players[1].board[2].cardId, 'emp-nagne')
  assert.equal(done.players[1].hand.length, enemy.hand.length + 1)
  assert.equal(done.players[1].stats[STAT.SUMMONS], 1)
})

test('동시에 돌아오는 나그네는 모두 복귀한 뒤 각자 한 번씩 등장한다', () => {
  const state = scenario('emp-recruit')
  const [player] = state.players
  for (const lastSlot of [0, 1]) {
    player.exile.push({ cardId: 'emp-nagne-duo', instanceId: state.nextInstanceId++, returnTurn: state.turn + 2, lastSlot })
  }

  const first = pass(pass(state))
  assert.deepEqual(first.players[0].board.slice(0, 2).map(unit => unit.cardId), ['emp-nagne-duo', 'emp-nagne-duo'])
  const done = place(place(first, 2), 3)
  assert.deepEqual(done.players[0].board.slice(2, 4).map(unit => unit.cardId), ['emp-nagne', 'emp-nagne'])
  assert.equal(done.pendingSummon, null)
  assert.equal(done.players[0].stats[STAT.SUMMONS], 2)
})

test('동시 복귀로 전장이 차면 추가 소환이 없고 자리를 못 잡은 하수인은 복귀 예약을 잃는다', () => {
  const state = scenario('emp-recruit')
  const [player] = state.players
  const entries = Array.from({ length: 3 }, () => ({
    cardId: 'emp-nagne-duo', instanceId: state.nextInstanceId++, returnTurn: state.turn + 2,
  }))
  player.exile.push(...entries)
  while (player.board.filter(slot => !slot).length > 2) addUnit(state, 0, 'emp-recruit')

  const returned = pass(pass(state))
  assert.equal(returned.pendingSummon, null)
  assert.deepEqual(returned.players[0].board.slice(-2).map(unit => unit.instanceId), entries.slice(0, 2).map(card => card.instanceId))
  assert.equal(returned.players[0].exile[0].instanceId, entries[2].instanceId)
  assert.equal(returned.players[0].exile[0].returnTurn, undefined)
})

test('복귀한 문지기는 다른 문지기를 부를 수 없고, 불러온 대역과 적은 각자 턴에 복귀한다', () => {
  const state = scenario('hanna-stage-door')
  const [first, second, standin] = ['hanna-empty-cell-warden', 'hanna-empty-cell-warden', 'hanna-doomed-standin']
    .map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))
  const enemy = addUnit(state, 1, 'bloodline-coffin-keeper')
  const other = addUnit(state, 1, 'emp-recruit')
  state.players[0].exile.push(first, second, standin)

  const entered = place(choose(play(state), first), 0)
  assert.ok(!legalBattleActions(entered, 0).some(action => Object.values(action.choices ?? {}).includes(second.instanceId)))

  const returned = place(choose(entered, standin), 1)
  const done = choose(returned, enemy)

  assert.equal(done.players[0].board[0].instanceId, first.instanceId)
  assert.deepEqual(done.players[0].exile.map(card => card.instanceId), [second.instanceId, standin.instanceId])
  assert.equal(done.players[0].exile[1].returnTurn, done.players[1].exile[0].returnTurn)
  assert.equal(done.players[1].exile[0].instanceId, enemy.instanceId)
  assert.equal(done.players[1].graveyard.length, 0)
  assert.equal(done.players[1].board[0], null)

  const firstEnemyTurn = pass(done)
  assert.equal(firstEnemyTurn.players[1].board[0], null)
  assert.equal(firstEnemyTurn.players[0].board[1], null)

  const allyTurn = pass(firstEnemyTurn)
  assert.equal(allyTurn.players[0].board[1].instanceId, standin.instanceId)
  assert.deepEqual(allyTurn.players[0].exile.map(card => card.instanceId), [second.instanceId])
  assert.equal(allyTurn.players[1].board[0], null)
  assert.equal(allyTurn.players[1].board[1].instanceId, other.instanceId)
  assert.ok(!allyTurn.pendingChoice)

  const back = pass(allyTurn)
  assert.equal(back.players[1].board[0].instanceId, enemy.instanceId)
  assert.equal(back.players[1].exile.length, 0)
  assert.equal(back.players[0].board[1].instanceId, standin.instanceId)
})

for (const [cardId, targetOwner] of [
  ['hanna-cell-magician', 0], ['hanna-prison-merchant', 0], ['hanna-doomed-standin', 1],
]) {
  test(`${cardId}의 후속 효과는 대상이 유폐 공간으로 이동했을 때만 발동한다`, () => {
    const card = cardsById.get(cardId)
    const targets = ['emp-recruit', 'sample-iron-mountain']

    if (targetOwner === 1) targets.push('bloodline-natalia')

    for (const targetId of targets) {
      const state = scenario(cardId)
      const target = addUnit(state, targetOwner, targetId, cardsById.get(targetId).tags)
      const entered = play(state, state.players[0].hand[0].instanceId, 1)
      const choice = legalBattleActions(entered, 0).find(action => action.type === BATTLE_ACTION.SELECT_EFFECT
        && Object.values(action.choices).includes(target.instanceId))

      assert.ok(choice, targetId)

      const result = applyBattleAction(entered, 0, choice)
      const player = result.players[0]
      const victim = result.players[targetOwner]
      const source = player.board[1]
      const exiled = targetId !== 'sample-iron-mountain'

      assert.equal(victim.exile.some(entry => entry.instanceId === target.instanceId), exiled, targetId)
      if (targetId === 'bloodline-natalia') {
        assert.deepEqual(victim.hand, state.players[1].hand)
        assert.equal(pass(pass(pass(result))).players[1].board[0].instanceId, target.instanceId)
      }
      if (cardId === 'hanna-cell-magician') {
        const bonus = exiled ? 2 : 0

        assert.deepEqual([source.attack, source.health], [card.attack + bonus, card.health + bonus], targetId)
      } else if (cardId === 'hanna-prison-merchant') {
        assert.equal(player.hand.length, exiled ? 2 : 0, targetId)
      } else {
        assert.equal(player.exile.some(entry => entry.cardId === cardId), exiled, targetId)
        assert.equal(source?.cardId, exiled ? undefined : cardId, targetId)
      }
    }
  })
}

test('만화경은 상대 턴의 첫 피해만 막고 한나 자신의 턴에는 발동하지 않는다', () => {
  const state = scenario('emp-recruit', pair)
  const attacker = addUnit(state, 0, 'emp-recruit')
  const health = state.players[1].health
  const attack = { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: HERO_TARGET }
  const blocked = applyBattleAction(state, 0, attack)

  assert.throws(() => createBattle([hanna, decks[0]], { seed: 44 }), /Opponent-only hero/)
  assert.equal(blocked.players[1].heroId, 'hero-hanna')
  assert.equal(blocked.players[1].health, health)
  assert.ok(blocked.history.some(event => event.kind === BATTLE_EVENT.HERO_DAMAGE_PREVENTED && event.amount === attacker.attack))
  assert.equal(dealDamage(blocked, 0, attacker.instanceId, HERO_TARGET, 3), 3)

  const next = applyBattleAction(blocked, 0, { type: BATTLE_ACTION.END_TURN })

  assert.equal(dealDamage(next, 0, attacker.instanceId, HERO_TARGET, 2, DAMAGE_KIND.POISON), 2)

  const nextOpponentTurn = applyBattleAction(next, 1, { type: BATTLE_ACTION.END_TURN })

  assert.equal(dealDamage(nextOpponentTurn, 0, attacker.instanceId, HERO_TARGET, 2), 0)
  assert.equal(nextOpponentTurn.players[1].health, health - 5)
})

test('상대 턴에 탈진 피해를 한 번 막아도 자기 턴에는 누적된 탈진 피해를 받는다', () => {
  const state = scenario('emp-recruit', pair)
  const player = state.players[1]
  const health = player.health

  player.deck = []
  drawCards(state, 1, 1)

  assert.equal(player.fatigue, 1)
  assert.equal(player.health, health)
  assert.equal(state.history.at(-1).kind, BATTLE_EVENT.HERO_DAMAGE_PREVENTED)

  const afterDraw = applyBattleAction(state, 0, { type: BATTLE_ACTION.END_TURN })

  assert.equal(afterDraw.players[1].fatigue, 2)
  assert.equal(afterDraw.players[1].health, health - 2)
  assert.equal(afterDraw.history.at(-1).kind, BATTLE_EVENT.FATIGUE)
})

test('AI는 한나의 첫 피해 방어를 소모한 뒤 영웅을 처치할 수 있다', () => {
  const state = scenario('emp-recruit', pair)

  state.players[0].hand = []
  state.players[0].mana = 0
  state.players[1].health = 1
  addUnit(state, 0, 'emp-recruit')
  addUnit(state, 0, 'emp-recruit')

  const first = chooseStandardAction(state, 0)

  assert.equal(first.type, BATTLE_ACTION.ATTACK)

  const afterBlock = applyBattleAction(state, 0, first)
  const second = chooseStandardAction(afterBlock, 0)

  assert.equal(afterBlock.players[1].health, 1)
  assert.equal(applyBattleAction(afterBlock, 0, second).result.winner, 0)
})

test('만화경은 유폐된 아군 하수인과 충분한 마나가 있어도 사용 능력이 없다', () => {
  const state = applyBattleAction(scenario('emp-recruit', pair), 0, { type: BATTLE_ACTION.END_TURN })
  state.players[1].mana = 10
  state.players[1].exile.push({ cardId: 'hanna-cell-magician', instanceId: state.nextInstanceId++ })

  assert.ok(!legalBattleActions(state, 1).some(action => action.type === BATTLE_ACTION.POWER))
})

test('유폐 복귀 영웅 능력은 마나 4로 비용 4 이하의 유폐된 아군 하수인을 빈 칸에 배치한다', t => {
  const heroId = 'test-exile-recovery'
  const effect = {
    type: 'moveCard', target: 'chosenFriendlyExileCard', to: 'board',
    filter: { type: 'unit', maxCost: 4 }, allowExileRecovery: true,
  }
  t.after(registerTestHero({ ...findHero(hanna.heroId), id: heroId, power: { cost: 4, effects: [effect] } }))
  const initial = scenario('emp-recruit', [decks[0], { ...hanna, heroId }])
  const state = applyBattleAction(initial, 0, { type: BATTLE_ACTION.END_TURN })
  const player = state.players[1]
  const ally = { cardId: 'hanna-cell-magician', instanceId: state.nextInstanceId++ }
  const expensive = { cardId: 'hanna-empty-cell-warden', instanceId: state.nextInstanceId++ }
  const spell = { cardId: 'hanna-stage-door', instanceId: state.nextInstanceId++ }
  const enemy = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
  const powers = () => legalBattleActions(state, 1).filter(action => action.type === BATTLE_ACTION.POWER)

  state.deferOpponentChoices = true
  state.players[0].exile.push(enemy)
  player.exile.push(expensive, spell)
  player.mana = 4
  assert.deepEqual(powers(), [])

  player.exile.push(ally)
  player.mana = 3
  assert.deepEqual(powers(), [])

  player.mana = 4
  const [action, ...otherActions] = powers()

  assert.deepEqual(otherActions, [])
  assert.deepEqual(Object.values(action.choices), [ally.instanceId])

  const pending = applyBattleAction(state, 1, action)
  const slot = BATTLE_RULES.BOARD_SLOTS - 1
  const placed = applyBattleAction(pending, 1, { type: BATTLE_ACTION.PLACE_SUMMON, slot })

  assert.equal(pending.players[1].mana, 0)
  assert.equal(placed.players[1].board[slot].instanceId, ally.instanceId)
  assert.deepEqual(placed.players[1].exile, [expensive, spell])
  assert.equal(placed.players[1].powerUsed, true)

  for (let index = 0; index < BATTLE_RULES.BOARD_SLOTS; index++) addUnit(state, 1, 'emp-recruit')

  assert.deepEqual(powers(), [])
})
