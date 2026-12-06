import assert from 'node:assert/strict'
import test from 'node:test'
import { cardsById, registerBattleCards } from '../src/data/cards/index.ts'
import { getChallenge } from '../src/data/challenges/index.ts'
import { decks } from '../src/data/decks/index.ts'
import { prepareChallenge } from '../src/game/challenges/battle.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../src/game/battle/index.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { moveCard } from '../src/game/battle/board/zones.ts'
import { effectiveCardCost } from '../src/game/battle/cardCost.ts'
import { runEffects } from '../src/game/battle/resolution/runEffects.ts'
import { drawCards } from '../src/game/battle/turn/drawCards.ts'
import { isBattleDeckReady } from '../src/game/decks/rules.ts'
import { addUnit, scenario } from './scenario.mjs'

function spell(id, effects) {
  return { id, faction: 'npc', type: 'spell', cost: 0, tags: [], collectible: false,
    effects: effects.map(effect => ({ trigger: 'onPlay', ...effect })) }
}

function cast(state, cardId) {
  const entry = state.players[state.active].hand.find(card => card.cardId === cardId)

  return applyBattleAction(state, state.active, { type: 'cast', instanceId: entry.instanceId })
}

function end(state) {
  return applyBattleAction(state, state.active, { type: 'end-turn' })
}

test('프리뷰마다 기록과 전장을 독립적으로 복사하고 내부의 공유 참조는 보존한다', () => {
  const state = scenario('system-second-mana')
  const subject = { type: 'card', id: 'emp-recruit', owner: 0 }
  state.history.push({ kind: 'sample', turn: 1, owner: 0, source: subject, targets: [subject] })
  state.players[0].summonedByCard = JSON.parse('{"__proto__":2}')

  const index = state.history.length - 1
  const action = { type: 'mana-token', instanceId: state.players[0].hand[0].instanceId }
  const seed = state.randomState + 1
  const first = previewBattleAction(state, 0, seed, action)
  const second = previewBattleAction(state, 0, seed, action)

  assert.deepEqual(first, applyBattleAction({ ...state, randomState: seed }, 0, action))
  assert.equal(first.history[index].source, first.history[index].targets[0])
  first.history[index].source.id = 'modified'
  first.players[0].summonedByCard.__proto__++
  assert.equal(second.history[index].source.id, 'emp-recruit')
  assert.equal(state.history[index].source.id, 'emp-recruit')
  assert.equal(state.players[0].summonedByCard.__proto__, 2)
  assert.equal(second.players[0].summonedByCard.__proto__, 2)
  assert.equal(state.players[0].hand.length, 1)
})

test('프리뷰에서 지원하지 않는 값은 필드명과 자료형을 담은 오류를 낸다', () => {
  const state = scenario('system-second-mana')
  const action = { type: 'mana-token', instanceId: state.players[0].hand[0].instanceId }

  for (const [value, type] of [[new Set(), 'Set'], [new Map(), 'Map'], [Symbol(), 'symbol'], [() => 1, 'function']]) {
    state.players[0].stats.example = value
    assert.throws(() => previewBattleAction(state, 0, state.randomState, action), {
      name: 'TypeError', message: `Unsupported battle preview field 'example': ${type}`,
    })
  }
})

function unitWithDiscountedCopy(cost) {
  const id = `test-discounted-copy-${cost}`

  return { id, faction: 'neutral', type: 'unit', cost, attack: 1, health: 1, tags: [], collectible: false, effects: [
    { trigger: 'onEnter', type: 'createAdjustedCard', cardSource: 'self', side: 'friendly', zone: 'deck', amount: 1, shuffle: true,
      costReduction: 1, minimumCost: 1 },
  ] }
}

test('출전 복사본을 다시 내면 내 덱에 들어가는 새 복사본의 할인이 최소 비용 1까지 누적된다', t => {
  const card = unitWithDiscountedCopy(4)
  t.after(registerBattleCards([card]))
  let state = scenario(card.id)
  state.players[0].deck = []

  for (const [slot, expectedCost] of [3, 2, 1, 1].entries()) {
    const source = state.players[0].hand[0]
    source.statBonus = { attack: 2, health: 2 }
    const adjustment = source.costAdjustment
    state = applyBattleAction(state, 0, { type: 'summon', instanceId: source.instanceId, slot })
    const [copy] = state.players[0].deck

    assert.equal(copy.cardId, card.id)
    assert.notEqual(copy.instanceId, source.instanceId)
    assert.equal(copy.costAdjustment, (adjustment ?? 0) - 1)
    assert.equal(copy.statBonus, undefined)
    assert.equal(source.costAdjustment, adjustment)
    drawCards(state, 0, 1)
    assert.equal(effectiveCardCost(state.players[0].hand[0], card, state, 0), expectedCost)
  }
})

test('출전 복사본은 무대 뒤의 대역이 부여한 할인은 계승하고 이번 사용만의 할인은 계승하지 않는다', t => {
  const card = unitWithDiscountedCopy(3)
  t.after(registerBattleCards([card]))

  for (const permanent of [true, false]) {
    const state = scenario(card.id)
    const player = state.players[0]
    const source = player.hand[0]
    player.deck = []

    if (permanent) {
      const double = { cardId: 'hanna-backstage-double', instanceId: state.nextInstanceId++ }
      placeUnit(state, 0, 0, double)
      assert.equal(moveCard(state, 0, double.instanceId, { to: 'exile' }), true)
      runEffects(state)
    } else {
      source.nextUseCostReduction = 1
    }

    assert.equal(effectiveCardCost(source, card, state, 0), 2)
    const played = applyBattleAction(state, 0, { type: 'summon', instanceId: source.instanceId, slot: 0 })
    const [copy] = played.players[0].deck

    assert.equal(copy.nextUseCostReduction, undefined)
    assert.equal(effectiveCardCost(copy, card, played, 0), permanent ? 1 : 2)
  }
})

test('정회원 총회 준비가 완료되면 생성한 현장 진압 명령 한 장만 0코스트가 된다', () => {
  const projectId = 'association-general-assembly-project'
  const reward = cardsById.get('association-field-order')
  let state = scenario(projectId)
  const player = state.players[0]

  player.hand.push({ cardId: reward.id, instanceId: state.nextInstanceId++ })
  for (let i = 0; i < 4; i++) player.hand.push({ cardId: 'emp-recruit', instanceId: state.nextInstanceId++ })

  state = applyBattleAction(state, 0, { type: 'start-project', instanceId: player.hand[0].instanceId })
  for (const [slot, unit] of state.players[0].hand.filter(card => card.cardId === 'emp-recruit').entries()) {
    state = applyBattleAction(state, 0, { type: 'summon', instanceId: unit.instanceId, slot })
  }

  assert.equal(state.players[0].project.completed, true)
  assert.deepEqual(state.players[0].hand.filter(card => card.cardId === reward.id)
    .map(card => effectiveCardCost(card, reward, state, 0)), [reward.cost, 0])
})

test('기간제 보정은 대상 소유자의 턴 종료만 세고 영구 보정과 독립적으로 만료된다', t => {
  const card = spell('test-duration', [
    { type: 'buff', target: 'allFriendlyUnits', attack: 2, duration: 1 },
    { type: 'buff', target: 'allFriendlyUnits', attack: 2 },
    { type: 'buff', target: 'allEnemyUnits', attack: -2, duration: 2 },
  ])

  t.after(registerBattleCards([card]))
  let state = scenario(card.id)
  addUnit(state, 0, 'emp-recruit')
  addUnit(state, 1, 'emp-recruit')
  state = cast(state, card.id)
  const attacks = () => state.players.map(p => p.board[0].attack)

  assert.deepEqual(attacks(), [5, 0])
  state = end(state)
  assert.deepEqual(attacks(), [3, 0])
  state = end(state)
  state = end(state)
  assert.deepEqual(attacks(), [3, 0])
  state = end(state)
  assert.deepEqual(attacks(), [3, 1])
})

test('마나 결정은 현재 마나만 올리고 마나 상한에서 멈춘다', () => {
  for (const [mana, expected] of [[0, 1], [2, 3], [10, 10]]) {
    const state = scenario('system-second-mana')

    state.players[0].mana = mana
    state.players[0].maxMana = 2
    const action = { type: 'mana-token', instanceId: state.players[0].hand[0].instanceId }
    const player = applyBattleAction(state, 0, action).players[0]

    assert.equal(player.mana, expected)
    assert.equal(player.maxMana, 2)
  }
})

test('다음 턴 마나 감소는 한 번만 적용되며 최대 마나에 영향을 주지 않는다', t => {
  const card = spell('test-next-mana', [{ type: 'scheduleTurnStart', side: 'enemy', effects: [{ type: 'changeMana', amount: -2 }] }])

  t.after(registerBattleCards([card]))
  let state = end(cast(scenario(card.id), card.id))

  assert.equal(state.players[1].mana, 0)
  assert.equal(state.players[1].maxMana, 1)
  state = end(end(state))
  assert.equal(state.players[1].mana, 2)
  assert.equal(state.players[1].maxMana, 2)
})

test('마나 서리는 중첩되고 자동 시전·0코스트 카드에도 본문보다 먼저 적용된 뒤 턴 종료에 만료된다', t => {
  const frost = 'npc-iron-mountain-mana-frost'
  const refill = spell('test-frost-refill', [{ type: 'changeMana', amount: 2 }])
  const auto = { ...refill, id: 'test-frost-auto', effects: [...refill.effects, { type: 'castSourceFromHand', trigger: 'onDraw' }] }
  t.after(registerBattleCards([refill, auto]))
  let state = scenario(frost)
  const enemy = state.players[1]

  state.players[0].hand.push({ cardId: frost, instanceId: state.nextInstanceId++ })
  enemy.hand = [{ cardId: refill.id, instanceId: state.nextInstanceId++ }]
  enemy.deck.push({ cardId: auto.id, instanceId: state.nextInstanceId++ })
  enemy.maxMana = 0
  state = end(cast(cast(state, frost), frost))

  assert.equal(state.players[1].mana, 2)
  assert.equal(state.players[1].turnReactions.length, 2)
  state.players[1].mana = 5
  const action = { type: 'cast', instanceId: state.players[1].hand[0].instanceId }
  const preview = previewBattleAction(state, 1, state.randomState, action)
  state = applyBattleAction(state, 1, action)

  assert.equal(state.players[1].mana, 5)
  assert.deepEqual(preview.players, state.players)
  state = end(state)
  assert.equal(state.players[1].turnReactions, undefined)
})

test('턴 시작 선택과 예약을 해결한 후의 마나로 강제 출전하고 드로우 뒤 다시 검사한다', t => {
  const schedule = spell('test-schedule', [
    { type: 'scheduleTurnStart', side: 'enemy', effects: [
      { type: 'repair', target: 'chosenFriendlyUnit', targetKey: 'patient', amount: 1 },
      { type: 'changeMana', amount: -2 },
    ] },
  ])
  const forced = { ...cardsById.get('emp-recruit'), id: 'test-forced', cost: 4, forcedPlayFromHand: true,
    effects: [{ type: 'changeMana', trigger: 'turnStart', amount: 2 }] }
  const cheap = { ...forced, id: 'test-cheap-forced', cost: 1 }

  t.after(registerBattleCards([schedule, forced, cheap]))
  const setup = scenario(schedule.id)
  const enemy = setup.players[1]
  const patient = addUnit(setup, 1, 'emp-guard')

  setup.deferOpponentChoices = true
  patient.health--
  enemy.maxMana = 4
  enemy.hand = [{ cardId: forced.id, instanceId: setup.nextInstanceId++ }]
  enemy.deck.push({ cardId: cheap.id, instanceId: setup.nextInstanceId++ })
  const waiting = end(cast(setup, schedule.id))

  assert.equal(waiting.pendingChoice.owner, 1)
  assert.equal(waiting.players[1].mana, 5)
  assert.equal(waiting.players[1].board.filter(Boolean).length, 1)
  const choice = legalBattleActions(waiting, 1).find(action => action.type === 'select-effect')
  const resolved = applyBattleAction(structuredClone(waiting), 1, choice)
  const side = resolved.players[1]

  assert.deepEqual(side.hand.map(entry => entry.cardId), [forced.id])
  assert.ok(side.board.some(unit => unit?.cardId === cheap.id))
  assert.equal(side.mana, 2)
  assert.equal(side.board[0].health, patient.maxHealth)
  assert.equal(side.nextTurnStartEffects, undefined)
})

test('자기 턴 예약은 등록 순서대로 한 번만 실행하고 그 안에서 만든 예약은 다음 자기 턴까지 대기한다', t => {
  const card = spell('test-scheduled-chain', [
    { type: 'scheduleTurnStart', effects: [{ type: 'changeMana', amount: -10 }] },
    { type: 'scheduleTurnStart', effects: [{ type: 'changeMana', amount: 3 },
      { type: 'scheduleTurnStart', effects: [{ type: 'draw', amount: 1 }] }] },
  ])

  t.after(registerBattleCards([card]))
  let state = end(end(cast(scenario(card.id), card.id)))

  assert.equal(state.players[0].mana, 3)
  assert.equal(state.players[0].nextTurnStartEffects.length, 1)
  const handSize = state.players[0].hand.length
  state = end(end(state))
  assert.equal(state.players[0].hand.length, handSize + 2)
  assert.equal(state.players[0].nextTurnStartEffects, undefined)
})

test('턴 시작 효과가 끝난 뒤 손에서 강제로 출전한 하수인은 이번 턴 시작 효과를 받지 않는다', t => {
  const forced = { ...cardsById.get('emp-recruit'), id: 'test-start-after-forced', forcedPlayFromHand: true,
    cost: 0, effects: [{ trigger: 'turnStart', type: 'changeMana', amount: 2 }] }

  t.after(registerBattleCards([forced]))
  const state = scenario('emp-recruit')
  state.players[1].hand = [{ cardId: forced.id, instanceId: state.nextInstanceId++ }]
  const next = end(state)

  assert.ok(next.players[1].board.some(unit => unit?.cardId === forced.id))
  assert.equal(next.players[1].mana, 1)
  assert.equal(end(end(next)).players[1].mana, 4)
})

test('복귀한 하수인의 턴 시작 효과와 중독 사망으로 생긴 빈칸을 반영해 드로우 전에 강제로 출전한다', t => {
  const recruit = cardsById.get('emp-recruit')
  const watcher = { ...recruit, id: 'test-opening-watcher', effects: [{ trigger: 'turnStart', type: 'changeMana', amount: 2 }] }
  const forced = { ...recruit, id: 'test-opening-forced', cost: 3, forcedPlayFromHand: true }

  t.after(registerBattleCards([watcher, forced]))
  const state = scenario(recruit.id)
  const enemy = state.players[1]
  const victim = { cardId: watcher.id, instanceId: state.nextInstanceId++ }
  const returning = { cardId: watcher.id, instanceId: state.nextInstanceId++ }
  const lastSlot = enemy.board.length - 1

  placeUnit(state, 1, 0, victim)
  enemy.board[0].statuses = { poison: { stacks: 1, duration: null, applier: 0, sourceId: 0 } }
  enemy.board[0].health = 1
  for (let slot = 1; slot < lastSlot; slot++) addUnit(state, 1, recruit.id)
  enemy.exile.push({ ...returning, lastSlot, returnTurn: state.turn + 1 })
  enemy.hand = [{ cardId: forced.id, instanceId: state.nextInstanceId++ }]

  const next = end(state)
  const side = next.players[1]
  const events = next.history.slice(state.history.length)

  assert.equal(side.board[lastSlot].instanceId, returning.instanceId)
  assert.ok(side.graveyard.some(entry => entry.instanceId === victim.instanceId))
  assert.equal(side.board[0].cardId, forced.id)
  assert.equal(side.mana, 0)
  assert.deepEqual(events.filter(entry => ['death', 'play', 'draw'].includes(entry.kind)).map(entry => entry.kind),
    ['death', 'play', 'draw'])
})

test('복귀한 하수인의 오라에 의한 사망을 중독 피해보다 먼저 처리한다', t => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-return-aura',
    auras: [{ type: 'stat', target: 'allFriendlyUnits', health: -1 }] }

  t.after(registerBattleCards([source]))
  const state = scenario('emp-recruit')
  const enemy = state.players[1]
  const wounded = addUnit(state, 1, 'emp-guard')
  const poisoned = addUnit(state, 1, 'emp-guard')

  wounded.health = 1
  poisoned.statuses = { poison: { stacks: 1, duration: null, applier: 0, sourceId: 0 } }
  enemy.exile.push({ cardId: source.id, instanceId: state.nextInstanceId++, returnTurn: state.turn + 1 })
  const next = end(state)
  const events = next.history.slice(state.history.length)

  assert.deepEqual(events.filter(entry => entry.kind === 'death' || entry.kind === 'unitDamage').map(entry => entry.kind),
    ['death', 'unitDamage'])
  assert.ok(next.players[1].graveyard.some(card => card.instanceId === wounded.instanceId))
})

test('전장 재배치는 같은 시드로 재현되고 하수인의 상태와 턴 종료 구독을 보존한다', t => {
  const card = spell('test-shuffle-board', [{ type: 'shuffleBoard', side: 'enemy' }])

  t.after(registerBattleCards([card]))
  const setup = scenario(card.id)
  const golem = { cardId: 'principia-boiler-golem', instanceId: setup.nextInstanceId++ }

  placeUnit(setup, 1, 0, golem)
  setup.players[1].board[0].health = 2
  setup.players[1].board[0].attacked = true
  setup.randomState = 1
  const shuffled = cast(setup, card.id)
  const board = shuffled.players[1].board
  const slot = board.findIndex(unit => unit?.instanceId === golem.instanceId)

  assert.ok(slot > 0)
  assert.deepEqual(board, cast(setup, card.id).players[1].board)
  assert.deepEqual(board[slot], setup.players[1].board[0])
  assert.equal(end(end(shuffled)).players[1].board[slot].health, 3)
})

test('도전 상대는 1장 덱·시작 손패 0장으로 첫 턴에 드로우하고 동일 후보군에서 손과 덱에 생성한다', t => {
  const tag = 'test-encounter-pool'
  const pool = ['test-pool-a', 'test-pool-b'].map(id => ({ ...spell(id, []), tags: [tag] }))
  const source = spell('test-encounter-opening', ['hand', 'deck'].map(zone => ({
    type: 'createRandomCard', zone, filter: { tag }, shuffle: true,
  })))

  t.after(registerBattleCards([source, ...pool]))
  const encounter = prepareChallenge({ ...getChallenge('iron-mountain'),
    opponentDeckOverride: { cards: [{ cardId: source.id, count: 1 }], openingHandSize: 0 } }, decks[0])
  const opponent = encounter.decks[1]

  assert.ok(isBattleDeckReady(opponent, cardsById, true))
  assert.ok(!isBattleDeckReady(opponent, cardsById))
  assert.ok(!isBattleDeckReady({ ...opponent, openingHandSize: 1 }, cardsById, true))
  let state = encounter.createInitial({ seed: 44, startingPlayer: 1 })
  assert.equal(state.players[1].hand.length, 0)
  assert.deepEqual(legalBattleActions(state, 1).filter(action => action.type === 'mulligan'), [{ type: 'mulligan', replace: [] }])
  for (const owner of [0, 1]) state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })
  assert.deepEqual(state.players[1].hand.map(card => card.cardId), [source.id])
  const result = cast(state, source.id)
  const enemy = result.players[1]

  assert.deepEqual(result, cast(state, source.id))
  assert.equal(enemy.fatigue, 0)
  assert.equal(enemy.hand.length, 1)
  assert.equal(enemy.deck.length, 1)
  for (const entry of [...enemy.hand, ...enemy.deck]) assert.ok(pool.some(card => card.id === entry.cardId))
  assert.notEqual(enemy.hand[0].instanceId, enemy.deck[0].instanceId)
})
