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
