import { readFileSync } from 'node:fs'
import { ACTION_STRATEGIES } from '../src/game/ai/strategies/index.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseBeamAction } from '../src/game/ai/strategies/beam/index.ts'
import { chooseStandardAction } from '../src/game/ai/strategies/standard.ts'
import { applyBattleAction, createBattle } from '../src/game/battle/index.ts'
import { decks } from '../src/data/decks/index.ts'
import { cardsById } from '../src/data/cards/index.ts'
import { addUnit } from './scenario.mjs'

function projectOpening() {
  const pair = ['deck-empire', 'hellfire-joshua'].map(id => decks.find(deck => deck.id === id))
  let state = createBattle(pair, { seed: 44, deferOpponentChoices: true })

  for (const owner of [0, 1]) state = applyBattleAction(state, owner, chooseStandardAction(state, owner))

  return applyBattleAction(state, 0, { type: 'end-turn' })
}

test('빔 탐색은 1마나에서 동전 이후의 소환을 비교하고, 쓸 곳이 없으면 프로젝트를 착수한다', () => {
  const state = projectOpening()
  const player = state.players[1]
  const token = player.hand.find(card => card.cardId === 'system-second-mana')
  const project = player.hand.find(card => card.cardId === 'principia-city-labyrinth')
  const first = chooseBeamAction(state, 1)

  assert.deepEqual(first, { type: 'mana-token', instanceId: token.instanceId })
  const second = chooseBeamAction(applyBattleAction(state, 1, first), 1)

  assert.equal(second.type, 'summon')
  const summoned = player.hand.find(card => card.instanceId === second.instanceId)

  assert.equal(cardsById.get(summoned.cardId).cost, 2)
  player.hand = [token, project]
  player.powerUsed = true
  assert.deepEqual(chooseBeamAction(state, 1), { type: 'start-project', instanceId: project.instanceId })
})

test('정체불명 수비 하수인은 보존하고 처치가 확정되면 공격한다', () => {
  const state = projectOpening()
  const attacker = addUnit(state, 1, 'principia-guardian-heracles')

  attacker.concealedCost = 6
  assert.notEqual(chooseBeamAction(state, 1).type, 'attack')
  state.players[0].health = attacker.attack
  assert.deepEqual(chooseBeamAction(state, 1), { type: 'attack', attackerId: attacker.instanceId, target: 'hero' })
})

test('빔 탐색은 실제 숨은 패·정체·난수에 의존하지 않으며 두 전략 모두 미리보기 상한을 지킨다', () => {
  const state = projectOpening()
  const target = addUnit(state, 0, 'principia-infi-forbidden-tome')

  target.concealedCost = 6
  const hidden = structuredClone(state)
  const original = structuredClone(state)

  hidden.players[0].hand[0].cardId = 'emp-recruit'
  hidden.players[0].board[0].cardId = 'principia-unleashed-yokai'
  hidden.randomState = 999
  for (const player of hidden.players) player.deck.reverse()

  assert.deepEqual(chooseBeamAction(state, 1), chooseBeamAction(hidden, 1))
  for (const choose of [chooseStandardAction, chooseBeamAction]) {
    const budget = { limit: 2, used: 0 }
    const action = choose(state, 1, undefined, budget)

    assert.ok(budget.used > 0 && budget.used <= budget.limit)
    assert.doesNotThrow(() => applyBattleAction(state, 1, action))
  }
  assert.deepEqual(state, original)
})

test('실제 협회 전장에서 빔 64와 128이 제재를 쓰기 전에 공격 두 번으로 승리한다', () => {
  const path = new URL('../scripts/ai-simulation/pattern/cases/two-attack-finish.json', import.meta.url)
  const { state } = JSON.parse(readFileSync(path, 'utf8'))

  for (const limit of [64, 128]) {
    let position = state

    for (let hit = 0; hit < 2; hit++) {
      const budget = { limit, used: 0 }
      const action = ACTION_STRATEGIES['beam-combined'](position, state.active, undefined, budget)

      assert.equal(action.type, 'attack')
      assert.equal(action.target, 'hero')
      assert.ok(budget.used <= limit)
      position = applyBattleAction(position, state.active, action)
    }
    assert.equal(position.result.winner, state.active)
  }
})
