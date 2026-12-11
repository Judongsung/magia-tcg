import assert from 'node:assert/strict'
import test from 'node:test'
import { COMBAT_TAGS } from '../../src/constants/battle/rules.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { STATUS } from '../../src/constants/battle/mechanics.ts'
import { leaveBoard } from '../../src/game/battle/board/zones.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { refreshProjects } from '../../src/game/battle/projects/projects.ts'
import { addStatus } from '../../src/game/battle/board/status.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play } from '../helpers/actions.mjs'

test('네온과 로즈의 진형 보너스는 양쪽 전장에서 지정 칸과 대상 조건을 따른다', () => {
  for (const owner of [0, 1]) {
    const state = scenario('emp-recruit')
    const board = state.players[owner].board
    const slot = number => owner === 0 ? number - 1 : board.length - number
    const place = (cardId, number) => {
      const entry = { cardId, instanceId: state.nextInstanceId++ }

      placeUnit(state, owner, slot(number), entry)

      return board[slot(number)]
    }
    const neon = place('principia-engineer-heart-neon', 1)
    const neighbor = place('principia-engineer-heart-code', 2)
    const rose = place('principia-engineer-heart-rose', 6)
    const offPosition = place('principia-engineer-heart-spark', 3)
    const ordinary = place('emp-recruit', 4)

    refreshAuras(state)

    for (const unit of [neon, neighbor, rose, offPosition, ordinary]) {
      const base = cardsById.get(unit.cardId)
      const inFormation = unit === neon || unit === rose

      assert.equal(unit.attack, base.attack + Number(inFormation || unit === neighbor) + Number(unit === neon), unit.cardId)
      assert.equal(unit.maxHealth, base.health + Number(inFormation))
    }

    board[slot(2)] = null
    board[slot(6)] = null
    board[slot(5)] = rose
    refreshAuras(state)

    assert.equal(neon.attack, cardsById.get(neon.cardId).attack + 1)
    assert.equal(offPosition.attack, cardsById.get(offPosition.cardId).attack)

    board[slot(4)] = null
    board[slot(2)] = ordinary
    refreshAuras(state)

    assert.equal(ordinary.attack, cardsById.get(ordinary.cardId).attack)
    assert.equal(rose.maxHealth, cardsById.get(rose.cardId).health)
    assert.equal(neon.attack, cardsById.get(neon.cardId).attack + 1)

    board[slot(1)] = null
    board[slot(4)] = neon
    refreshAuras(state)

    assert.equal(neon.attack, cardsById.get(neon.cardId).attack)
    assert.equal(rose.attack, cardsById.get(rose.cardId).attack)
  }
})

test('전용 칸의 앵커는 도발을 얻고 인접한 아군 엔지니어 하트의 피해만 줄인다', () => {
  for (const owner of [0, 1]) {
    const state = scenario('emp-recruit')
    const board = state.players[owner].board
    const slot = number => owner === 0 ? number - 1 : board.length - number
    function place(cardId, number) {
      placeUnit(state, owner, slot(number), { cardId, instanceId: state.nextInstanceId++ })

      return board[slot(number)]
    }
    const anchor = place('principia-engineer-heart-anchor', 3)
    const member = place('principia-engineer-heart-code', 2)
    const ordinary = place('emp-guard', 4)
    const distant = place('principia-engineer-heart-rose', 5)
    const hit = unit => dealDamage(state, 1 - owner, 0, unit.instanceId, 2)

    refreshAuras(state)
    assert.ok(anchor.tags.includes(COMBAT_TAGS.TAUNT))
    assert.equal(hit(member), 1)
    assert.equal(hit(ordinary), 2)
    assert.equal(hit(distant), 2)

    board[slot(3)] = null
    board[slot(1)] = anchor
    refreshAuras(state)
    assert.ok(!anchor.tags.includes(COMBAT_TAGS.TAUNT))
    assert.equal(hit(member), 2)
  }
})

test('비트는 공격한 멤버 정면을 겨냥하며 기술 단계별 턴 한도를 적용한다', () => {
  for (const technology of [0, 2]) {
    let state = scenario('emp-recruit')
    const member = slot => {
      const entry = { instanceId: state.nextInstanceId++, cardId: 'principia-engineer-heart-code' }
      placeUnit(state, 0, slot, entry)
      state.players[0].board[slot].summonedTurn--

      return entry
    }
    const attackers = [member(0), member(1), member(2)]
    placeUnit(state, 0, 3, { instanceId: state.nextInstanceId++, cardId: 'principia-engineer-heart-beat' })
    for (const slot of [0, 1, 2, 3]) {
      placeUnit(state, 1, slot, { instanceId: state.nextInstanceId++, cardId: 'principia-engineer-heart-code' })
    }
    if (technology) addStatus(state.players[0].statuses, STATUS.TECHNOLOGY, 0, 0, technology)
    const health = state.players[1].board[0].health

    for (const unit of attackers) state = applyBattleAction(state, 0, { type: 'attack', attackerId: unit.instanceId, target: 'hero' })

    assert.deepEqual(state.players[1].board.slice(0, 4).map(unit => unit.health), [
      health - 2, technology ? health - 2 : health, health, health,
    ])
  }
})

test('코드의 2장 드로우는 버릴 카드 선택 후 재개해도 한 번만 적용된다', () => {
  const state = scenario('emp-recruit')
  const player = state.players[0]
  for (const [slot, name] of [[1, 'spark'], [2, 'anchor'], [4, 'code']]) {
    placeUnit(state, 0, slot, { cardId: 'principia-engineer-heart-' + name, instanceId: state.nextInstanceId++ })
  }
  const before = player.deck.length
  const pending = applyBattleAction(state, 0, { type: 'end-turn' })
  assert.equal(pending.players[0].deck.length, before - 2)
  assert.equal(pending.pendingChoice.step.effect.type, 'discardFromHand')
  const next = applyBattleAction(structuredClone(pending), 0, legalBattleActions(pending, 0)[0])
  assert.equal(next.players[0].deck.length, before - 2)
  assert.equal(next.players[0].hand.length, player.hand.length + 1)
})

test('유나이티드 스타는 출전한 칸의 효과만 적용한다', () => {
  for (let slot = 0; slot < 6; slot++) {
    let state = scenario('principia-engineer-heart-united-star')
    const player = state.players[0]
    player.health = 15
    player.deck = ['spark', 'anchor', 'rose'].map(name => ({
      cardId: 'principia-engineer-heart-' + name, instanceId: state.nextInstanceId++,
    }))
    const enemy = addUnit(state, 1, 'emp-guard', ['stealth'])
    enemy.health = enemy.maxHealth = 12
    if (slot === 5) {
      placeUnit(state, 0, 0, { cardId: 'principia-engineer-heart-beat', instanceId: state.nextInstanceId++ })
      player.board[0].attacked = true
    }

    state = play(state, player.hand[0].instanceId, slot)
    if (state.pendingChoice) {
      assert.equal(slot, 1)
      const pick = legalBattleActions(state, 0).find(action => Object.values(action.choices ?? {}).includes(enemy.instanceId))
      assert.ok(pick)
      state = applyBattleAction(state, 0, pick)
    }

    const next = state.players[0]
    const star = next.board[slot]
    assert.equal(next.health, slot === 2 ? 20 : 15)
    assert.equal(state.players[1].board[0].health, slot === 1 ? 4 : slot === 3 ? 8 : 12)
    assert.equal(next.hand.length, slot === 4 ? 3 : 0)
    assert.equal(star.tags.includes(COMBAT_TAGS.SHIELD), slot === 2)
    assert.equal(star.tags.includes(COMBAT_TAGS.CHARGE), slot === 5)
    assert.equal(star.attack, slot === 5 ? 9 : 7)
    if (slot === 0) assert.equal(next.board.filter(Boolean).length, 3)
    if (slot === 5) assert.equal(next.board[0].attacked, false)
  }
})

test('무대 프로젝트는 지정 칸의 서로 다른 멤버를 기록하고 처음 기록한 멤버로 턴당 한 번 기술 단계를 올린다', () => {
  const state = play(scenario('principia-engineer-heart-stage'))
  const player = state.players[0]
  function summon(name, slot) {
    const cardId = 'principia-engineer-heart-' + name
    if (player.board[slot]) leaveBoard(state, 0, slot)
    placeUnit(state, 0, slot, { cardId, instanceId: state.nextInstanceId++ })
    refreshProjects(state)
  }

  summon('neon', 5)
  assert.equal(player.project.progress, 0)
  summon('neon', 0)
  summon('spark', 1)
  assert.equal(player.project.progress, 2)
  assert.equal(player.statuses[STATUS.TECHNOLOGY].stacks, 1)
  state.turn += 2
  summon('neon', 0)
  assert.equal(player.statuses[STATUS.TECHNOLOGY].stacks, 1)
  summon('anchor', 2)
  summon('beat', 3)
  summon('code', 4)
  assert.equal(player.project.members.length, 5)
  assert.equal(player.project.completed, false)
  state.turn += 2
  summon('rose', 5)
  assert.equal(player.statuses[STATUS.TECHNOLOGY].stacks, 3)
  assert.equal(player.project.completed, true)
})

test('극적인 재결합은 부활 후보가 세 장이어도 최대 두 장까지만 선택한다', () => {
  const state = scenario('principia-engineer-heart-reunion')
  const player = state.players[0]
  const cards = ['principia-engineer-heart-spark', 'principia-engineer-heart-anchor', 'principia-engineer-heart-rose']

  player.graveyard.push(...cards.map(cardId => ({ cardId, instanceId: state.nextInstanceId++ })))

  const pending = play(state)
  const first = applyBattleAction(pending, 0, legalBattleActions(pending, 0)[0])
  const choices = legalBattleActions(first, 0)
  const stop = choices.find(action => Object.values(action.choices).includes('stop'))

  assert.ok(stop)
  assert.deepEqual(first.pendingChoice.step.context.placedSlots, [1])
  assert.equal(first.players[0].board[1].cardId, cards[0])
  assert.equal(first.players[0].board[1].attacked, true)

  const stopped = applyBattleAction(first, 0, stop)
  const completed = applyBattleAction(first, 0, choices.find(action => action !== stop))

  assert.equal(stopped.players[0].board.filter(Boolean).length, 1)
  assert.equal(completed.players[0].board[2].cardId, cards[1])
  assert.ok(completed.players[0].graveyard.some(entry => entry.cardId === cards[2]))
  assert.equal(completed.pendingChoice, null)
})

test('부활 선택 순서와 관계없이 선택을 마친 후 지정 칸 순서로 등장 효과를 처리한다', () => {
  const definitions = ['anchor', 'spark'].map(name => ({
    ...cardsById.get('principia-engineer-heart-' + name), id: 'test-reunion-' + name,
    effects: [{ type: 'draw', trigger: 'onEnter', amount: 1 }],
  }))
  const state = scenario('principia-engineer-heart-reunion', undefined, definitions)
  const pile = definitions.map(card => ({ cardId: card.id, instanceId: state.nextInstanceId++ }))
  state.players[0].graveyard.push(...pile)
  let current = play(state)
  const drawCount = current.players[0].deck.length

  for (const entry of pile) {
    assert.equal(current.players[0].deck.length, drawCount)
    const pick = legalBattleActions(current, 0).find(action => Object.values(action.choices).includes(entry.instanceId))
    current = applyBattleAction(structuredClone(current), 0, pick)
  }
  assert.deepEqual(current.history.filter(event => event.kind === 'draw').slice(-2).map(event => event.source.id),
    [...definitions].reverse().map(card => card.id))
})
