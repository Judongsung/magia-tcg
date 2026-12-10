import assert from 'node:assert/strict'
import test from 'node:test'
import { createCardDraft, draftCardDefinition } from '../../src/data/workshop/cardDraft.ts'
import { validDraftEffects } from '../../src/data/workshop/effects/effectValidation.ts'
import { winningHeroAttack } from '../../src/game/ai/search.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { pass } from '../helpers/actions.mjs'
import { addUnit, scenario } from '../helpers/scenario.mjs'

function setup(offense = { type: 'buff', target: 'self', attack: 2, health: 0 }) {
  const abilities = [
    { id: 'attack', kind: 'triggered', rule: { trigger: 'onAttacking', ...offense } },
    { id: 'defend', kind: 'triggered', rule: { trigger: 'onAttackTargeted', type: 'buff', target: 'self', attack: 0, health: 2 } },
  ]

  assert.ok(validDraftEffects(abilities, 'unit'))

  const card = draftCardDefinition({ ...createCardDraft(), attack: 2, health: 4, abilities })
  const state = scenario('emp-recruit', undefined, [card])

  for (const owner of [0, 1]) {
    placeUnit(state, owner, 0, { instanceId: state.nextInstanceId++, cardId: card.id })
    state.players[owner].board[0].summonedTurn = 0
  }

  const attackerId = state.players[0].board[0].instanceId
  const target = state.players[1].board[0].instanceId

  return { state, attack: { type: 'attack', attackerId, target } }
}

test('attack and defense buffs apply before damage and only the initiator gains attack', () => {
  const { state, attack } = setup()
  const next = applyBattleAction(state, 0, attack)
  const [attacker, defender] = next.players.map(player => player.board[0])

  assert.deepEqual([attacker.attack, attacker.health, attacker.maxHealth], [4, 2, 4])
  assert.deepEqual([defender.attack, defender.health, defender.maxHealth], [2, 2, 6])
  assert.equal(next.history.findLast(entry => entry.kind === 'attack').attackPower, 4)

  const again = pass(pass(next))
  const result = applyBattleAction(again, 0, { ...attack, target: 'hero' })

  assert.equal(result.players[0].board[0].attack, 6)
  assert.equal(result.players[1].health, again.players[1].health - 6)
})

test('an attack trigger can remove the defender before its health buff and retaliation', () => {
  const { state, attack } = setup({ type: 'damage', target: 'eventSourceUnit', amount: 4 })
  const result = applyBattleAction(state, 0, attack)

  assert.equal(result.players[1].board[0], null)
  assert.equal(result.players[0].board[0].health, 4)
})

test('choosing a buff target resumes the original attack once', () => {
  const { state, attack } = setup({ type: 'buff', target: 'chosenFriendlyUnit', attack: 2, health: 0 })
  const pending = applyBattleAction(state, 0, { ...attack, target: 'hero' })
  const choice = legalBattleActions(pending, 0).find(action => action.type === 'select-effect')

  assert.ok(choice)
  assert.equal(pending.players[1].health, state.players[1].health)

  const result = applyBattleAction(pending, 0, choice)

  assert.equal(result.players[1].health, state.players[1].health - 4)
  assert.deepEqual(result.history.filter(entry => entry.kind === 'attack').map(entry => entry.attackPower), [4])
})

test('hero lethal previews include damage gained on attack', () => {
  const { state, attack } = setup()
  state.players[1].health = 4

  const move = winningHeroAttack(state, 0, legalBattleActions(state, 0), { limit: 1, used: 0 })

  assert.deepEqual(move, { ...attack, target: 'hero' })
  assert.equal(applyBattleAction(state, 0, move).result.winner, 0)
})

test('Following Disciple gains attack power for one attack after a friendly attack', () => {
  const state = scenario('emp-recruit')
  const disciple = addUnit(state, 0, 'emp-following-disciple')
  const ally = addUnit(state, 0, 'emp-recruit')
  const defender = addUnit(state, 1, 'emp-recruit')
  defender.attack = 0
  defender.health = 4
  defender.maxHealth = 4

  const attack = (battle, attacker, target) => applyBattleAction(battle, battle.active,
    { type: 'attack', attackerId: attacker.instanceId, target })

  const first = attack(state, disciple, defender.instanceId)
  assert.equal(first.players[1].board[0].health, 2)

  const preceded = attack(state, ally, 'hero')
  const second = attack(preceded, disciple, defender.instanceId)
  assert.equal(second.players[1].board[0].health, 1)
  assert.equal(second.players[0].board[0].attack, 2)
  assert.equal(second.history.findLast(entry => entry.kind === 'attack').attackPower, 3)

  const newTurn = pass(pass(second))
  const next = attack(newTurn, disciple, 'hero')
  assert.equal(next.players[1].health, newTurn.players[1].health - 2)
})
