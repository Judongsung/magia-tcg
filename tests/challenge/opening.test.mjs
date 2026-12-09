import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_EVENT } from '../../src/constants/battle/events.ts'
import { BATTLE_ACTION } from '../../src/constants/battle/rules.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { drawCards } from '../../src/game/battle/turn/drawCards.ts'
import { ironMountainPreview } from '../../src/samples/ironMountain.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { IRON_MOUNTAIN, TIME_FREEZE } from './fixtures.mjs'

const RELEASE = 'npc-iron-mountain-release'
const SPELL_POOL = ['avalanche', 'fury', 'whiteout', 'mana-frost', 'fault', 'echo'].map(name => 'npc-iron-mountain-' + name)

function startChallenge() {
  let state = ironMountainPreview.createInitial({ seed: 44 })

  assert.deepEqual(state.players[1].deck.map(entry => entry.cardId), [RELEASE])
  assert.equal(state.players[1].hand.length, 0)
  for (const owner of [0, 1]) state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })

  return state
}

test('철산은 항상 선공이며 첫 드로우 직후 해방을 마나 1로 자동 시전한다', () => {
  const state = startChallenge()
  const [player, opponent] = state.players
  const events = state.history.filter(entry => entry.owner === 1 &&
    (entry.kind === BATTLE_EVENT.DRAW || entry.kind === BATTLE_EVENT.PLAY))

  assert.equal(ironMountainPreview.createInitial({ seed: 1, startingPlayer: 0 }).startingPlayer, 1)
  assert.equal(state.startingPlayer, 1)
  assert.equal(state.active, 1)
  assert.equal(state.turn, 1)
  assert.ok(player.hand.some(entry => entry.cardId === 'system-second-mana'))
  assert.deepEqual(events.map(entry => entry.kind), [BATTLE_EVENT.DRAW, BATTLE_EVENT.PLAY])
  assert.equal(events[1].cardId, RELEASE)
  assert.ok(!opponent.hand.some(entry => entry.cardId === RELEASE))
  assert.deepEqual(opponent.graveyard.map(entry => entry.cardId), [RELEASE])
  assert.equal(opponent.stats[STAT.SPELLS], 1)
  assert.equal(opponent.stats[STAT.SPELL_MANA], 1)
  assert.equal(opponent.maxMana, 10)
  assert.equal(opponent.mana, 0)
  assert.equal(opponent.deck.length, 1)
  assert.ok(SPELL_POOL.includes(opponent.deck[0].cardId))
})

test('해방은 뽑을 때 비용을 낼 수 없으면 손에 남고 이후 일반 시전이 가능하다', () => {
  const state = scenario(TIME_FREEZE.id)
  const player = state.players[0]
  const instanceId = state.nextInstanceId++

  player.deck = [{ cardId: RELEASE, instanceId }]
  player.mana = 0
  drawCards(state, 0, 1)
  runEffects(state)

  assert.ok(player.hand.some(entry => entry.instanceId === instanceId))
  assert.equal(player.stats[STAT.SPELLS] ?? 0, 0)
  assert.equal(player.deck.length, 0)

  player.mana = 1
  const cast = applyBattleAction(state, 0, { type: 'cast', instanceId })

  assert.equal(cast.players[0].stats[STAT.SPELL_MANA], 1)
  assert.ok(SPELL_POOL.includes(cast.players[0].deck[0].cardId))
})

test('철산의 후속 주문 여섯 종은 드로우 시 마나 5로 시전되어 효과를 적용하고 덱을 보충한다', () => {
  const state = startChallenge()

  const ally = addUnit(state, 0, 'emp-bishin-master')
  const boss = state.players[1].board.find(Boolean)

  for (const cardId of SPELL_POOL) {
    const battle = structuredClone(state)
    const enemy = battle.players[1]
    const instanceId = battle.nextInstanceId++

    enemy.deck = [{ cardId, instanceId }]
    battle.randomState = 1
    const playerTurn = applyBattleAction(battle, 1, { type: 'end-turn' })
    const next = applyBattleAction(playerTurn, 0, { type: 'end-turn' })
    const [player, opponent] = next.players
    const target = player.board.find(Boolean)

    assert.equal(opponent.mana, 5, cardId)
    assert.equal(opponent.stats[STAT.TURN_SPELLS], 1, cardId)
    assert.ok(opponent.graveyard.some(entry => entry.instanceId === instanceId), cardId)
    assert.equal(opponent.deck.length, 1, cardId)
    assert.ok(SPELL_POOL.includes(opponent.deck[0].cardId), cardId)
    if (cardId.endsWith('-avalanche')) assert.equal(target.health, ally.health - 2)
    if (cardId.endsWith('-fury')) assert.equal(opponent.board.find(Boolean).attack, boss.attack + 2)
    if (cardId.endsWith('-whiteout')) assert.equal(target.attack, ally.attack - 2)
    if (cardId.endsWith('-mana-frost')) {
      player.maxMana = 4
      const turn = applyBattleAction(next, 1, { type: 'end-turn' })

      assert.equal(turn.players[0].maxMana, 5)
      assert.equal(turn.players[0].mana, 5)
      const supply = turn.players[0].hand.find(card => card.cardId === 'npc-iron-mountain-expedition-supply')
      const played = applyBattleAction(turn, 0, { type: BATTLE_ACTION.CAST, instanceId: supply.instanceId })

      assert.equal(played.players[0].mana, 4)
    }
    if (cardId.endsWith('-fault')) assert.ok(player.board.indexOf(target) > 0)
    if (cardId.endsWith('-echo')) {
      assert.equal(opponent.hand.length, 2)
      assert.ok(opponent.hand.every(card => SPELL_POOL.includes(card.cardId)))
      const casts = legalBattleActions(next, 1).filter(action => action.type === 'cast')

      assert.deepEqual(casts.map(action => action.instanceId).sort(), opponent.hand.map(card => card.instanceId).sort())
    }
  }
})

test('도전 시작 카드는 두 멀리건이 끝나면 지급되고 개발 샘플의 지원 카드는 포함되지 않는다', () => {
  const initial = ironMountainPreview.createInitial({ seed: 44 })
  const countSpell = state => state.players[0].hand.filter(card => card.cardId === TIME_FREEZE.id).length
  const partial = applyBattleAction(initial, 1, { type: 'mulligan', replace: [] })

  assert.equal(countSpell(initial), 0)
  assert.equal(countSpell(partial), 0)
  assert.ok(partial.players[1].board.every(unit => unit === null))
  assert.equal(partial.players[1].project, null)

  const state = applyBattleAction(partial, 0, { type: 'mulligan', replace: partial.players[0].hand.map(card => card.instanceId) })

  assert.equal(countSpell(state), 1)
  assert.equal(state.afterMulligan, undefined)
  assert.equal(state.players[0].mana, 0)
  assert.equal(state.players[0].project, null)
  assert.equal(state.players[1].project.cardId, 'npc-iron-mountain-phase-1')
  assert.equal(state.players[1].project.progress, 0)
  assert.ok(state.players[0].board.every(unit => unit === null))
  assert.deepEqual(state.players[1].board.filter(Boolean).map(unit => unit.cardId), [IRON_MOUNTAIN.id])
  assert.equal(countSpell(applyBattleAction(state, 1, { type: 'end-turn' })), 1)
})
