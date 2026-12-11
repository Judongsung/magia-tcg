import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { decks } from '../../src/catalog/index.ts'
import { playableOfficialHeroes } from '../../src/catalog/heroes/index.ts'
import { applyBattleAction, createBattle, legalBattleActions } from '../../src/game/battle/index.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, pass, place } from '../helpers/actions.mjs'

test('카스투노바 대공은 자신이 놓일 칸이 있으면 출전하고 조건을 충족한 만큼 부활시킨다', () => {
  for (const [openSlots, healing, candidates, revived] of [
    [0, 12, 2, 0], [1, 12, 2, 0], [2, 12, 2, 1], [3, 12, 2, 2], [3, 12, 1, 1], [2, 12, 0, 0], [2, 11, 2, 0],
  ]) {
    const state = scenario('bloodline-grand-duke')
    const player = state.players[0]
    const duke = player.hand[0]
    const label = `빈 칸 ${openSlots}, 회복 ${healing}, 무덤 후보 ${candidates}`

    for (let i = openSlots; i < BATTLE_RULES.BOARD_SLOTS; i++) addUnit(state, 0, 'emp-recruit')
    player.stats[STAT.HERO_HEALING] = healing
    player.graveyard = Array.from({ length: candidates }, () => ({
      cardId: 'bloodline-herald', instanceId: state.nextInstanceId++,
    }))

    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === duke.instanceId)
    assert.equal(Boolean(action), openSlots > 0, label)
    if (!action) continue

    let next = applyBattleAction(state, 0, action)
    while (next.pendingSummon) {
      const placement = legalBattleActions(next, 0).find(candidate => candidate.type === 'place-summon')
      assert.ok(placement, label)
      next = applyBattleAction(next, 0, placement)
    }

    assert.ok(next.players[0].board.some(unit => unit?.instanceId === duke.instanceId), label)
    assert.equal(next.players[0].graveyard.length, candidates - revived, label)
    assert.equal(next.players[0].board.filter(unit => unit?.cardId === 'bloodline-herald').length, revived, label)
  }
})

test('프리셋 덱 대전이 합법 행동만으로 종료되고 카드 ID와 전장 상태가 일관된다', () => {
  for (const [index, deck] of decks.entries()) {
    const player = playableOfficialHeroes.some(hero => hero.id === deck.heroId) ? deck : decks[0]
    const seed = 44
    const pair = deck.playerPresetId ? [decks[0], deck] : [player, decks[(index + 1) % decks.length]]
    let state = createBattle(pair, { seed })
    let sequence = seed + index

    for (const owner of [0, 1]) state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })

    for (let step = 0; !state.result; step++) {
      assert.ok(step < 1800, deck.id)

      const owner = state.pendingChoice?.owner ?? state.pendingSummon?.controller ?? state.active
      const actions = legalBattleActions(state, owner).filter(action => action.type !== 'surrender')
      const candidates = actions.length > 1 ? actions.filter(action => action.type !== 'end-turn') : actions

      sequence = (Math.imul(1664525, sequence) + 1013904223) >>> 0
      state = applyBattleAction(state, owner, candidates[sequence % candidates.length])
      if (state.pendingChoice || state.pendingSummon) {
        assert.equal(state.pendingChoice?.owner ?? state.pendingSummon.controller, 0)
        continue
      }

      const entries = state.players.flatMap(player => [
        ...player.deck, ...player.hand, ...player.graveyard, ...player.exile, ...(player.project ? [player.project] : []),
        ...player.board.flatMap(unit => unit ? [unit, ...(unit.equipment ?? [])] : []),
      ])

      assert.equal(new Set(entries.map(entry => entry.instanceId)).size, entries.length, deck.id)
      for (const unit of state.players.flatMap(player => player.board).filter(Boolean)) {
        assert.ok(Number.isFinite(unit.attack) && unit.health <= unit.maxHealth, deck.id)
        if (!state.result) assert.ok(unit.health > 0, deck.id)
      }
    }
  }
})

test('아우렐리오의 현장 조립은 마지막 빈칸에도 소환하고 전장이 가득 차면 비활성화된다', () => {
  const deck = decks.find(candidate => candidate.heroId === 'hero-aurelio')
  const state = scenario('emp-recruit', [deck, deck])
  const lastSlot = BATTLE_RULES.BOARD_SLOTS - 1
  const power = () => legalBattleActions(state, 0).find(action => action.type === 'hero-power')

  for (let i = 0; i < lastSlot; i++) addUnit(state, 0, 'emp-recruit')
  state.players[0].mana = 2
  assert.ok(power())

  const done = place(applyBattleAction(state, 0, power()), lastSlot)

  assert.equal(done.players[0].board[lastSlot].cardId, 'principia-field-helper')
  assert.equal(done.players[0].mana, 0)

  addUnit(state, 0, 'emp-recruit')
  assert.equal(power(), undefined)
})

test('영웅 10명의 능력을 사용하고 비용과 턴당 사용 한도를 확인한다', () => {
  for (const hero of playableOfficialHeroes) {
    const deck = decks.find(candidate => candidate.heroId === hero.id)
    const state = scenario('emp-recruit', [deck, deck])
    const ally = addUnit(state, 0, 'emp-guard')

    ally.health--
    addUnit(state, 1, 'emp-recruit')

    const actions = legalBattleActions(state, 0).filter(action => action.type === 'hero-power')

    assert.ok(actions.length, hero.id)
    for (const action of actions) {
      let done = applyBattleAction(state, 0, action)

      while (done.pendingSummon || done.pendingChoice) {
        done = applyBattleAction(done, 0, legalBattleActions(done, 0)[0])
      }
      assert.equal(done.players[0].mana, 10 - hero.power.cost, hero.id)
      assert.equal(done.players[0].stats.heroPowerUses, 1)
      assert.ok(!legalBattleActions(done, 0).some(action => action.type === 'hero-power'))
      assert.equal(pass(pass(done)).players[0].powerUsed, false)
    }
  }
})

test('황금검은 장비 개별 ID별로 영웅 직접 공격을 세고 세 번째 공격에 승리한다', () => {
  const state = scenario('neutral-golden-sword-gehenna')
  const unit = addUnit(state, 0, 'emp-recruit')
  let done = play(state)

  for (let count = 1; count <= 3; count++) {
    done = applyBattleAction(done, 0, { type: 'attack', attackerId: unit.instanceId, target: 'hero' })
    assert.equal(done.players[0].board[0].equipment[0].heroAttackCount, count)
    if (count < 3) done = pass(pass(done))
  }

  assert.deepEqual(done.result, { winner: 0, reason: 'gehenna-victory' })
})

test('손으로 퇴각시킨 하수인은 다시 출전할 때 같은 ID로 기본 능력치와 상태를 받는다', () => {
  const state = scenario('neutral-retreat')
  const unit = addUnit(state, 0, 'emp-recruit')

  unit.health = 1
  unit.statuses = { poison: { stacks: 2, duration: 2, applier: 1, sourceId: 99 } }

  const retreat = play(state)
  const deployed = play(retreat, unit.instanceId, 3).players[0].board[3]

  assert.equal(deployed.instanceId, unit.instanceId)
  assert.equal(deployed.health, unit.maxHealth)
  assert.ok(!deployed.statuses?.poison)
})

test('임시 유폐는 상대의 다음 복귀 시점까지 기다린 뒤 원래 칸과 개별 ID를 복원한다', () => {
  const state = scenario('hanna-vanishing-trick')
  const unit = addUnit(state, 1, 'emp-recruit')
  const exiled = play(state)

  assert.equal(exiled.players[1].exile[0].instanceId, unit.instanceId)
  assert.equal(exiled.players[1].board[0], null)

  const first = pass(exiled)
  const returned = pass(pass(first))

  assert.equal(first.players[1].board[0], null)
  assert.equal(returned.players[1].board[0].instanceId, unit.instanceId)
  assert.equal(returned.players[1].exile.length, 0)
  assert.ok(legalBattleActions(returned, 1).some(action => action.attackerId === unit.instanceId))
})

test('진화한 요괴는 같은 ID로 손에 돌아오며 비용을 지불할 수 있으면 강제로 출전한다', () => {
  const state = scenario('neutral-missile')
  const unit = addUnit(state, 1, 'principia-escaped-yokai-subject')

  unit.health = 1
  state.players[1].maxMana = 9

  const killed = play(state)
  const entry = killed.players[1].hand.find(card => card.instanceId === unit.instanceId)

  assert.equal(entry.cardId, 'principia-starving-yokai-subject')

  const next = pass(killed)

  assert.ok(next.players[1].board.some(card => card?.instanceId === unit.instanceId && card.cardId === entry.cardId))
  assert.ok(next.players[1].mana < next.players[1].maxMana)
})
