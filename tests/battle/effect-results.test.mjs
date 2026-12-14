import { cardStatBonus } from '../../src/game/battle/board/statModifiers.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { copyPreviewState } from '../../src/game/battle/copyPreviewState.ts'
import { runEffects, resolveSummonPlacement, resumeChoice } from '../../src/game/battle/resolution/runEffects.ts'
import { selectionAt } from '../../src/game/battle/resolution/choicePlan.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function resolveGroup(state, effects) {
  const results = []
  state.actionSteps.push({
    kind: 'trigger', owner: 0, source: state.players[0].hand[0], trigger: 'onPlay', effects, context: { results },
  })
  runEffects(state)

  return results
}

test('effect results distinguish draws, burns and fatigue without including triggered draws', () => {
  const card = { id: 'extra-draw', type: 'spell', cost: 1, tags: [], effects: [{ trigger: 'onDraw', type: 'draw', amount: 1 }] }
  const state = scenario('emp-recruit', undefined, [card])
  const player = state.players[0]
  const extra = { cardId: card.id, instanceId: state.nextInstanceId++ }
  player.deck = [...player.deck.slice(0, 2), extra]
  while (player.hand.length < BATTLE_RULES.HAND_LIMIT - 2) {
    player.hand.push({ instanceId: state.nextInstanceId++, cardId: 'emp-recruit' })
  }

  const results = resolveGroup(state, [{ type: 'draw', amount: 1 }, { type: 'draw', amount: 2 }])

  assert.equal(results.length, 2)
  assert.deepEqual(results[0].draws, [{ ...extra, owner: 0, kind: 'draw' }])
  assert.deepEqual(results[1].draws.map(draw => draw.kind), ['burn', 'fatigue'])
  assert.equal(player.hand.length, BATTLE_RULES.HAND_LIMIT)
  assert.notEqual(results[0].path, results[1].path)
})

test('damage results sum actual damage across targets, including shield and overkill', () => {
  const state = scenario('emp-recruit')
  addUnit(state, 1, 'emp-recruit')
  addUnit(state, 1, 'emp-recruit', ['shield'])
  const results = resolveGroup(state, [{ type: 'damage', target: 'allEnemyUnits', amount: 5 }])

  assert.equal(results[0].damageDealt, 2)
})

test('summon results follow placement across cloned decisions without leaking between previews', () => {
  const state = scenario('emp-recruit')
  const results = resolveGroup(state, [{ type: 'summon', cardId: 'emp-recruit', amount: 2 }, { type: 'draw', amount: 1 }])
  const preview = copyPreviewState(state)
  const previewResults = preview.actionSteps.at(-2).context.results

  resolveSummonPlacement(preview, 2)
  resolveSummonPlacement(preview, 4)
  assert.deepEqual(previewResults[0].summonedUnits.map(entry => entry.instanceId),
    [preview.players[0].board[2].instanceId, preview.players[0].board[4].instanceId])
  assert.equal(previewResults[1].draws.length, 1)
  assert.equal(results[0].summonedUnits, undefined)
  assert.equal(results.length, 1)
})

test('a paused discovery publishes one result after the decision', () => {
  const state = scenario('emp-recruit')
  const results = resolveGroup(state, [{ type: 'discoverCard', offerCount: 2 }, { type: 'draw', amount: 1 }])
  assert.deepEqual(results, [])
  resumeChoice(state, selectionAt(state.pendingChoice.options, 0n))
  assert.deepEqual(results.map(result => result.type), ['discoverCard', 'draw'])
})

test('one effect uses distinct earlier outputs for target, condition and scaled stats', () => {
  const state = scenario('emp-recruit')
  const player = state.players[0]
  const original = player.hand[0]
  addUnit(state, 1, 'emp-recruit')
  const results = resolveGroup(state, [
    { type: 'createCard', zone: 'hand', cardId: 'emp-recruit', amount: 1 },
    { type: 'damage', target: 'allEnemyUnits', amount: 8 },
    { type: 'draw', amount: 1, requiresTargetKey: 'missing' },
    { type: 'buff', target: 'allFriendlyHandUnits', resultRefs: {
      target: { resultIndex: 0, field: 'createdCards' },
      attack: { resultIndex: 1, field: 'damageDealt', multiplier: 3, offset: 1 },
      health: { resultIndex: 0, field: 'createdCards' },
    } },
    { type: 'draw', amount: 1, resultRefs: { condition: { resultIndex: 2, field: 'drawnCards', min: 0, max: 0 } } },
    { type: 'draw', amount: 1, resultRefs: { condition: { resultIndex: 3, field: 'targets' } } },
  ])

  assert.equal(original.statModifiers, undefined)
  assert.deepEqual(cardStatBonus(player.hand[1]), { attack: 7, health: 1 })
  assert.deepEqual(results[3].targets, [player.hand[1].instanceId])
  assert.equal(results[2], undefined)
  assert.equal(results[4], undefined)
  assert.equal(results[5].draws.length, 1)
})

test('a full board skips only the summon and preserves the original effect indices', () => {
  const state = scenario('emp-recruit')
  const player = state.players[0]
  for (let i = 0; i < player.board.length; i++) addUnit(state, 0, 'emp-recruit')

  const results = resolveGroup(state, [
    { type: 'summon', cardId: 'emp-recruit', amount: 1 },
    { type: 'draw', amount: 1 },
    { type: 'draw', resultRefs: { amount: { resultIndex: 1, field: 'drawnCards', offset: 1 } } },
  ])

  assert.equal(results[0], undefined)
  assert.equal(results[1].draws.length, 1)
  assert.equal(results[2].draws.length, 2)
})

test('a discovery and two delayed placements keep their own results across previews', () => {
  const state = scenario('emp-recruit')
  const results = resolveGroup(state, [
    { type: 'discoverCard', offerCount: 2 },
    { type: 'summon', cardId: 'emp-recruit', resultRefs: { amount: { resultIndex: 0, field: 'createdCards', offset: 1 } } },
    { type: 'buff', target: 'allFriendlyUnits', resultRefs: {
      target: { resultIndex: 1, field: 'summonedUnits' }, attack: { resultIndex: 0, field: 'createdCards' },
    } },
  ])
  resumeChoice(state, selectionAt(state.pendingChoice.options, 0n))
  resolveSummonPlacement(state, 2)
  const copy = copyPreviewState(state)
  resolveSummonPlacement(copy, 3)

  assert.equal(results[1].summonedUnits.length, 1)
  assert.equal(results[2], undefined)
  assert.equal(copy.players[0].board[2].attack, state.players[0].board[2].attack + 1)
  assert.equal(copy.players[0].board[3].attack, copy.players[0].board[2].attack)
})
