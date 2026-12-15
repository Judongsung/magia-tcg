import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../../src/catalog/index.ts'
import { cardsById, registerBattleCards } from '../../src/game/cards/registry.ts'
import { officialCards } from '../../src/catalog/cards/index.ts'
import { applyBattleAction, legalBattleActions, previewBattleAction } from '../../src/game/battle/index.ts'
import { battleCards } from '../../src/game/battle/cards/cardCatalog.ts'
import { scenario } from '../helpers/scenario.mjs'
import { play } from '../helpers/actions.mjs'

test('상대 덱에 무작위 카드를 여러 장 생성할 때 이름을 공개하지 않고 합계만 한 번 기록한다', () => {
  const generator = { ...cardsById.get('emp-command'), id: 'test-generate-deck', effects: [
    { type: 'createRandomCard', trigger: 'onPlay', zone: 'deck', side: 'enemy', amount: 3, shuffle: true },
  ] }
  const state = scenario(generator.id, undefined, [generator])
  const next = play(state)
  const events = next.history.filter(entry => entry.kind === 'createInDeck')

  assert.equal(next.players[1].deck.length, state.players[1].deck.length + 3)
  assert.equal(events.length, 1)
  assert.equal(events[0].owner, 1)
  assert.equal(events[0].amount, 3)
  assert.equal(events[0].source.id, generator.id)
  assert.equal(events[0].targets, undefined)
  assert.equal(events[0].cardId, undefined)
})

test('무작위 생성은 해당 전투의 공방 카드만 포함하고 발견은 공식 카드만 조회한다', () => {
  const custom = { ...cardsById.get('emp-recruit'), id: 'test-custom-recruit' }
  const filter = { cardId: custom.id }
  const generator = { ...cardsById.get('emp-command'), id: 'test-generate', effects: [
    { type: 'createRandomCard', trigger: 'onPlay', zone: 'hand', filter },
  ] }
  const discover = { ...generator, id: 'test-discover', effects: [{ type: 'discoverCard', trigger: 'onPlay', filter }] }
  const generate = scenario(generator.id, undefined, [generator])
  const withCustom = scenario(generator.id, undefined, [generator, custom])
  const alternate = scenario(generator.id, undefined, [generator, { ...custom, attack: 99 }])
  const find = scenario(discover.id, undefined, [discover, custom])
  const casts = state => legalBattleActions(state, 0).filter(action => action.type === 'cast')

  assert.equal(casts(generate).length, 0)
  const cast = casts(withCustom)[0]
  const result = applyBattleAction(withCustom, 0, cast)
  const preview = previewBattleAction(withCustom, 0, withCustom.randomState, cast)

  assert.equal(result.players[0].hand.at(-1).cardId, custom.id)
  assert.ok(!result.history.some(entry => entry.kind === 'createInDeck'))
  assert.deepEqual(preview, result)
  assert.equal(battleCards(preview), battleCards(withCustom))
  assert.equal(battleCards(result), battleCards(withCustom))
  assert.equal(battleCards(result).get(custom.id).attack, custom.attack)
  assert.equal(battleCards(alternate).get(custom.id).attack, 99)
  assert.equal(casts(generate).length, 0)
  assert.equal(casts(find).length, 0)
})

test('원본 발견 풀에서 시드 44의 후보 세 장과 순서는 원본 두 주문과 일치한다', t => {
  const pair = ['deck-empire', 'deck-suwume'].map(id => decks.find(deck => deck.id === id))
  const originalPool = officialCards.filter(card => card.discoveryOrder !== undefined).map(card => card.id)
  const examples = {
    'neutral-clue-record': ['neutral-pursuer', 'neutral-martial-scribe', 'association-report'],
    'neutral-open-catalogue': ['neutral-battlemage', 'neutral-salvage-merchant', 'association-training'],
  }

  for (const [id, expected] of Object.entries(examples)) {
    const original = cardsById.get(id)
    const spell = { ...original, id: 'test-original-' + id,
      effects: original.effects.map(effect => ({ ...effect, cardIds: originalPool })) }
    t.after(registerBattleCards([spell]))
    const state = scenario(spell.id, pair)
    const beforeRoll = state.randomState
    const casts = legalBattleActions(state, 0).filter(action => action.type === 'cast')

    assert.equal(casts.length, 1)
    assert.equal(casts[0].choices, undefined)
    assert.equal(state.randomState, beforeRoll)

    const pending = applyBattleAction(state, 0, casts[0])
    const actions = legalBattleActions(pending, 0)
    const rolled = pending.randomState

    assert.notEqual(rolled, beforeRoll)
    assert.deepEqual(actions.map(action => action.choices['effects/0']), expected)
    assert.ok(actions.every(action => action.type === 'select-effect'))
    assert.deepEqual(legalBattleActions(pending, 0), actions)
    assert.equal(pending.players[0].graveyard.at(-1).cardId, spell.id)
    assert.throws(() => applyBattleAction(pending, 0, casts[0]), /Illegal battle action/)
    assert.throws(() => applyBattleAction(pending, 0, { type: 'end-turn' }), /Illegal battle action/)

    for (const action of actions) {
      const done = applyBattleAction(pending, 0, action)

      assert.equal(done.randomState, rolled)
      assert.equal(done.players[0].hand[0].cardId, action.choices['effects/0'])
    }
  }
})

test('기록 회수는 무덤 대상이 있어야 쓸 수 있고, 비용 지불 후에만 회수 대상을 고른다', () => {
  const state = scenario('neutral-salvage')
  const player = state.players[0]
  const spell = player.hand[0]

  assert.ok(!legalBattleActions(state, 0).some(action => action.instanceId === spell.instanceId))

  const target = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }

  player.graveyard.push(target)

  const pending = play(state)
  const options = legalBattleActions(pending, 0)

  assert.equal(pending.players[0].graveyard.at(-1).instanceId, spell.instanceId)
  assert.equal(options.length, 1)
  assert.equal(options[0].type, 'select-effect')
  assert.deepEqual(legalBattleActions(pending, 1), [])

  const done = applyBattleAction(pending, 0, options[0])

  assert.equal(done.players[0].hand[0].instanceId, target.instanceId)
  assert.equal(done.players[0].mana, pending.players[0].mana)
  assert.equal(done.history.filter(event => event.kind === 'play').length, 1)
  assert.equal(done.history.find(event => event.kind === 'play').targets[0].id, target.cardId)
})
