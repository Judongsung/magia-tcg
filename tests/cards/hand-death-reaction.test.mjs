import { cardStatBonus } from '../../src/game/battle/board/statModifiers.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { cardsById, registerBattleTestCard } from '../../src/game/cards/registry.ts'
import { parseCatalogSource } from '../../src/workshop/developmentCatalog.ts'
import { createCardDraft, draftCardDefinition, validCardAbilities } from '../../src/workshop/cardDraft.ts'
import { draftPreview } from '../../src/workshop/effects/effectCopy.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { moveCard } from '../../src/game/battle/board/zones.ts'
import { collectDeaths } from '../../src/game/battle/combat/deaths.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { expectedUnitStats } from '../../src/locales/battleAbility.ts'
import { getGameText } from '../../src/locales/index.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'

const handRule = { trigger: 'onFriendlyUnitDeath', activeZone: 'hand', type: 'buff', target: 'selfCard', attack: 1, health: 1 }
const boardRule = { ...handRule, activeZone: 'board', target: 'self', attack: 2 }
const draft = { ...createCardDraft(), cost: 1, attack: 2, health: 3, abilities: [
  { id: 'in-hand', kind: 'continuous', rule: handRule }, { id: 'on-board', kind: 'continuous', rule: boardRule },
] }
const watcher = draftCardDefinition(draft)

function entry(state, cardId) {
  return { instanceId: state.nextInstanceId++, cardId }
}

test('아군 사망 반응은 사본과 영역을 구분하며 같은 사망으로 진화하거나 뽑힌 카드는 소급하지 않는다', t => {
  t.after(registerBattleTestCard(watcher))
  const dying = { ...cardsById.get('emp-recruit'), id: 'test-dying-watcher', evolvesOnDeathTo: watcher.id,
    effects: [{ trigger: 'onDeath', type: 'draw', amount: 1 }] }
  t.after(registerBattleTestCard(dying))
  const state = scenario(watcher.id)
  const [own, enemy] = state.players
  const first = own.hand[0]
  const later = entry(state, watcher.id)
  const drawn = entry(state, watcher.id)
  const opposing = entry(state, watcher.id)

  own.deck = [drawn]
  enemy.hand = [opposing]
  state.active = 1
  placeUnit(state, 0, 0, entry(state, watcher.id))
  const boardWatcher = own.board[0]

  addUnit(state, 0, 'emp-recruit').health = 0
  collectDeaths(state)
  runEffects(state)
  own.hand.push(later)
  placeUnit(state, 0, 1, entry(state, dying.id))
  own.board[1].health = 0
  addUnit(state, 0, 'emp-recruit').health = 0
  addUnit(state, 1, 'emp-recruit').health = 0
  collectDeaths(state)
  runEffects(state)

  assert.deepEqual(cardStatBonus(first), { attack: 3, health: 3 })
  assert.deepEqual(cardStatBonus(later), { attack: 2, health: 2 })
  assert.deepEqual(cardStatBonus(opposing), { attack: 1, health: 1 })
  assert.equal(own.hand.length, 4)
  assert.ok(own.hand.slice(2).every(card => card.cardId === watcher.id && !cardStatBonus(card)))
  assert.equal(boardWatcher.attack, 8)
  assert.equal(boardWatcher.health, 6)

  addUnit(state, 0, 'emp-recruit').health = 0
  collectDeaths(state)
  runEffects(state)

  for (const card of own.hand.slice(2)) assert.deepEqual(cardStatBonus(card), { attack: 1, health: 1 })
  assert.deepEqual(cardStatBonus(opposing), { attack: 1, health: 1 })
})

test('손패의 능력치가 일반 출전과 효과 소환에 반영되고 퇴각 후 초기화된다', t => {
  t.after(registerBattleTestCard(watcher))

  for (const byEffect of [false, true]) {
    let state = scenario(watcher.id)
    state.active = 0
    const card = state.players[0].hand[0]
    const victim = addUnit(state, 0, 'emp-recruit')

    victim.equipment = [entry(state, 'principia-engineer-heart-jacket')]
    victim.health = 0
    collectDeaths(state)
    runEffects(state)
    assert.equal(cardStatBonus(card), undefined)
    assert.ok(moveCard(state, 0, victim.instanceId, { to: 'exile' }))
    collectDeaths(state)
    runEffects(state)
    assert.equal(cardStatBonus(card), undefined)

    const sacrifice = addUnit(state, 0, 'emp-recruit')
    state.events.push({ kind: 'effect', owner: 0, source: card, trigger: 'onPlay', path: 'test',
      effect: { type: 'sacrificeUnit' }, targetIds: [sacrifice.instanceId], choices: {} }, { kind: 'deaths' })
    runEffects(state)
    const expected = expectedUnitStats(state, 0, watcher, card)

    assert.deepEqual(expected, { attack: 3, health: 4 })
    if (byEffect) assert.ok(moveCard(state, 0, card.instanceId, { to: 'board' }))
    const action = legalBattleActions(state, 0).find(option => byEffect ? option.type === 'place-summon' : option.instanceId === card.instanceId)
    state = applyBattleAction(state, 0, action)
    const unit = state.players[0].board.find(unit => unit?.instanceId === card.instanceId)

    assert.equal(unit.attack, expected.attack)
    assert.equal(unit.health, expected.health)
    assert.equal(unit.maxHealth, expected.health)
    assert.ok(moveCard(state, 0, unit.instanceId, { to: 'hand' }))
    assert.equal(state.players[0].hand[0].statModifiers, undefined)
  }
})

test('공용 카드 편집기가 손패 사망 반응의 위치, 대상 및 설명을 보존한다', () => {
  assert.ok(validCardAbilities(draft))
  assert.equal(watcher.effects[0].activeZone, 'hand')
  assert.equal(watcher.effects[0].target, 'selfCard')
  assert.match(draftPreview(draft, getGameText()).copy.text, /패에 있는 동안 아군 하수인이 죽을 때마다/)
})

test('이번 턴의 아군 사망 반응은 시전 이후에만 발동하고 최후의 친위대와 중첩된다', () => {
  const reaction = { id: 'test-react-to-friendly-death', type: 'spell', cost: 4, tags: [], effects: [
    { trigger: 'onPlay', type: 'reactThisTurn', reactionTrigger: 'onFriendlyUnitDeath', effects: [
      { type: 'buff', target: 'allFriendlyHandUnits', attack: 1, health: 1 },
    ] },
  ] }
  const guard = 'emp-last-guard'
  const dying = { ...cardsById.get('emp-recruit'), id: 'test-resistance-dying', evolvesOnDeathTo: guard }
  let state = scenario(reaction.id, undefined, [reaction, dying])
  const caster = state.players[0].hand[0]
  const hand = [entry(state, guard), entry(state, 'emp-recruit'), entry(state, 'emp-command')]
  const [guardId, recruitId, spellId] = hand.map(card => card.instanceId)
  const bonus = id => cardStatBonus(state.players[0].hand.find(card => card.instanceId === id))

  assert.ok(parseCatalogSource('card', cardsById.get(guard), getGameText().cards[guard]))

  state.players[0].hand.push(...hand)
  addUnit(state, 0, 'emp-recruit').health = 0
  collectDeaths(state)
  runEffects(state)
  assert.deepEqual(bonus(guardId), { attack: 0, health: 1 })
  assert.equal(bonus(recruitId), undefined)

  const cast = { type: 'cast', instanceId: caster.instanceId }
  const expectedMana = state.players[0].mana - reaction.cost

  assert.ok(legalBattleActions(state, 0).some(option => option.type === cast.type && option.instanceId === cast.instanceId))
  state = applyBattleAction(state, 0, cast)
  assert.equal(state.players[0].mana, expectedMana)

  const evolving = entry(state, dying.id)

  placeUnit(state, 0, 0, evolving)
  state.players[0].board[0].health = 0
  addUnit(state, 0, 'emp-recruit').health = 0
  addUnit(state, 1, 'emp-recruit').health = 0
  collectDeaths(state)
  runEffects(state)

  assert.deepEqual(bonus(guardId), { attack: 2, health: 5 })
  assert.deepEqual(bonus(recruitId), { attack: 2, health: 2 })
  assert.equal(bonus(spellId), undefined)
  assert.equal(bonus(evolving.instanceId), undefined)
  assert.ok(state.players[0].hand.some(card => card.instanceId === evolving.instanceId && card.cardId === guard))

  state = applyBattleAction(state, 0, { type: 'end-turn' })
  assert.equal(state.active, 1)
  addUnit(state, 0, 'emp-recruit').health = 0
  collectDeaths(state)
  runEffects(state)

  assert.deepEqual(bonus(guardId), { attack: 2, health: 6 })
  assert.deepEqual(bonus(recruitId), { attack: 2, health: 2 })
  assert.deepEqual(bonus(evolving.instanceId), { attack: 0, health: 1 })
  assert.ok(cardsById.get(guard).tags.includes('taunt'))
})

test('선봉대원은 사망하면 손패의 하수인 한 장만 무작위로 강화한다', () => {
  for (const units of [[], ['emp-recruit', 'emp-guard']]) {
    const state = scenario('emp-vanguard')
    const player = state.players[0]
    const spell = entry(state, 'emp-volley')
    const candidates = units.map(cardId => entry(state, cardId))

    placeUnit(state, 0, 0, player.hand.pop())
    player.hand.push(spell, ...candidates)
    state.randomState = 1
    player.board[0].health = 0
    collectDeaths(state)
    runEffects(state)

    assert.equal(cardStatBonus(spell), undefined)
    assert.deepEqual(candidates.flatMap(card => cardStatBonus(card) ? [cardStatBonus(card)] : []), units.length ? [{ attack: 1, health: 1 }] : [])
    assert.equal(state.randomState === 1, !units.length)
  }
})

test('선봉대장은 죽을 때 패의 모든 하수인 강화에 +1/+1을 더한다', () => {
  const state = scenario('emp-vanguard-captain')
  const player = state.players[0]
  const spell = entry(state, 'emp-volley')
  const vanguard = { ...entry(state, 'emp-vanguard'), statModifiers: [{ attack: 2, health: 3 }] }
  const guard = entry(state, 'emp-guard')

  player.hand.push(spell, vanguard, guard)

  const play = legalBattleActions(state, 0).find(action => action.instanceId === player.hand[0].instanceId && action.slot === 0)
  const next = applyBattleAction(state, 0, play)
  const [unchangedSpell, buffedVanguard, buffedGuard] = next.players[0].hand
  const captain = next.players[0].board[0]

  assert.deepEqual([captain.attack, captain.health], [3, 2])
  assert.ok(captain.tags.includes('rush'))
  assert.deepEqual(cardStatBonus(buffedVanguard), cardStatBonus(vanguard))
  assert.equal(cardStatBonus(buffedGuard), undefined)
  captain.health = 0
  collectDeaths(next)
  runEffects(next)

  assert.equal(cardStatBonus(unchangedSpell), undefined)
  assert.deepEqual(cardStatBonus(buffedVanguard), { attack: 3, health: 4 })
  assert.deepEqual(cardStatBonus(buffedGuard), { attack: 1, health: 1 })
})

test('무인 양성은 덱에서 가져온 하수인 사본에만 +1/+1을 더한다', () => {
  const training = 'emp-martial-training'
  const state = scenario(training)
  const player = state.players[0]
  const spell = entry(state, 'emp-volley')
  const alreadyInHand = entry(state, 'emp-guard')
  const found = { ...entry(state, 'emp-guard'), statModifiers: [{ attack: 2, health: 3 }] }
  const action = { type: 'cast', instanceId: player.hand[0].instanceId }

  assert.ok(parseCatalogSource('card', cardsById.get(training), getGameText().cards[training]))
  player.deck = [spell]
  player.hand.push(alreadyInHand)
  assert.ok(!legalBattleActions(state, 0).some(option => option.instanceId === action.instanceId))

  player.deck.push(found)
  const result = applyBattleAction(state, 0, action)

  assert.deepEqual(result.players[0].deck, [spell])
  const [first, second] = result.players[0].hand
  assert.equal(result.players[0].hand.length, 2)
  assert.deepEqual(first, alreadyInHand)
  assert.equal(second.instanceId, found.instanceId)
  assert.deepEqual(cardStatBonus(second), { attack: 3, health: 4 })
  assert.equal(second.statModifiers[1].source.cardId, training)
  assert.equal(result.players[0].mana, player.mana - 2)
  assert.ok(!result.history.slice(state.history.length).some(event => event.kind === BATTLE_EVENT.DRAW))
})

test('덱 강화 효과는 시전 당시 내 덱에 남은 하수인만 강화하고 강화 수치는 출전에 반영된다', () => {
  const buffCard = draftCardDefinition({ ...createCardDraft(), type: 'spell', cost: 5, abilities: [
    { kind: 'triggered', id: 'deck-buff', rule: { trigger: 'onPlay', type: 'buff', target: 'allFriendlyDeckUnits', attack: 1, health: 1 } },
  ] })
  const state = scenario(buffCard.id, undefined, [buffCard])
  const [player, opponent] = state.players
  const handUnit = entry(state, 'emp-guard')
  const opponentUnit = entry(state, 'emp-guard')
  const deckSpell = entry(state, 'emp-volley')
  const secondUnit = { ...entry(state, 'emp-guard'), statModifiers: [{ attack: 2, health: 3 }] }
  const drawnUnit = entry(state, 'emp-guard')
  const cast = { type: 'cast', instanceId: player.hand[0].instanceId }

  player.hand.push(handUnit)
  player.deck = [deckSpell, secondUnit, drawnUnit]
  opponent.deck = [opponentUnit]

  const result = applyBattleAction(state, 0, cast)
  const [own, enemy] = result.players

  assert.equal(own.mana, 5)
  assert.deepEqual(own.hand, [handUnit])
  assert.deepEqual(enemy.deck, [opponentUnit])
  assert.deepEqual(own.deck.map(card => card.instanceId), [deckSpell, secondUnit, drawnUnit].map(card => card.instanceId))
  assert.deepEqual(own.deck.map(cardStatBonus), [undefined, { attack: 3, health: 4 }, { attack: 1, health: 1 }])
  drawCards(result, 0, 1)
  own.deck.push(entry(result, 'emp-guard'))
  drawCards(result, 0, 1)
  assert.deepEqual(cardStatBonus(own.hand[1]), { attack: 1, health: 1 })
  assert.equal(cardStatBonus(own.hand[2]), undefined)

  const play = legalBattleActions(result, 0).find(action => action.instanceId === drawnUnit.instanceId && action.slot === 0)
  const unit = applyBattleAction(result, 0, play).players[0].board[0]

  assert.deepEqual([unit.attack, unit.health], [3, 5])
})
