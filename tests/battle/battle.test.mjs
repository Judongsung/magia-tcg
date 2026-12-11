import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_ACTION, BATTLE_RULES, COMBAT_TAGS, HERO_TARGET, MANA_TOKEN_ID } from '../../src/constants/battle/rules.ts'
import { EFFECT_TARGET } from '../../src/constants/cards/effects.ts'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { registerBattleTestCard } from '../../src/game/cards/registry.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { playableOfficialHeroes } from '../../src/catalog/heroes/index.ts'
import { createBattle, applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { targetCandidates } from '../../src/game/battle/effects/targets.ts'

const pair = ['deck-empire', 'deck-suwume'].map(id => decks.find(deck => deck.id === id))
const keep = { type: 'mulligan', replace: [] }
const pass = { type: 'end-turn' }

function start(startingPlayer = 0) {
  const opening = createBattle(pair, { seed: 44, startingPlayer })

  return applyBattleAction(applyBattleAction(opening, 0, keep), 1, keep)
}

test('능력의 소환 위치를 고르는 동안 원래 기록을 보존하고 확정 순서로 기록한다', () => {
  const board = start()

  board.players[0].mana = 2

  const preview = applyBattleAction(board, 0, { type: 'hero-power' })
  const placed = applyBattleAction(preview, 0, { type: 'place-summon', slot: 0 })
  const nextTurn = applyBattleAction(placed, 0, pass)

  assert.deepEqual(board.history.map(event => event.kind), ['turn', 'draw'])
  assert.deepEqual(placed.history.slice(board.history.length), [
    { turn: 1, owner: 0, kind: 'power', heroId: board.players[0].heroId },
    { turn: 1, owner: 0, kind: 'summon', cardId: 'emp-recruit',
      source: { type: 'power', id: board.players[0].heroId, owner: 0 },
      targets: [{ type: 'card', id: 'emp-recruit', owner: 0 }] },
  ])
  assert.deepEqual(nextTurn.history.slice(placed.history.length), [
    { turn: 2, owner: 1, kind: 'turn' },
    { turn: 2, owner: 1, kind: 'draw' },
  ])
})

test('원본 시드 44의 시작 패와 양쪽 멀리건', () => {
  const opening = createBattle(pair, { seed: 44 })

  assert.deepEqual(opening.players.map(p => p.hand.map(c => c.cardId)), [
    ['emp-continental-campaign', 'emp-recruit', 'emp-royal-summons'],
    ['suwume-toxic-ecosystem', 'suwume-spread', 'suwume-viper', 'suwume-larva'],
  ])

  const ids = opening.players[0].hand.map(c => c.instanceId)

  assert.throws(() => applyBattleAction(opening, 0, { type: 'mulligan', replace: [ids[0], ids[0]] }))
  assert.throws(() => applyBattleAction(opening, 1, { type: 'mulligan', replace: ids }))

  const waiting = applyBattleAction(opening, 0, { type: 'mulligan', replace: ids.toReversed() })

  assert.ok(waiting.players[0].hand.every(c => !ids.includes(c.instanceId)))
  assert.ok(ids.every(id => waiting.players[0].deck.some(c => c.instanceId === id)))
  assert.equal(opening.players[0].mulliganDone, false)
  assert.throws(() => applyBattleAction(waiting, 0, keep))

  const playing = applyBattleAction(waiting, 1, keep)

  assert.deepEqual(playing.players.map(p => [p.hand.length, p.maxMana, p.mana]), [[4, 1, 1], [5, 0, 0]])
  assert.equal(playing.players[1].hand.at(-1).cardId, MANA_TOKEN_ID)
})

test('선후공 교대·후공 마나 결정·실패한 행동의 원자성', () => {
  const opening = start(1)

  assert.equal(opening.active, 1)

  const token = opening.players[0].hand.at(-1)
  const playToken = { type: 'mana-token', instanceId: token.instanceId }

  assert.throws(() => applyBattleAction(opening, 0, playToken))

  const turn = applyBattleAction(opening, 1, pass)
  const used = applyBattleAction(turn, 0, playToken)

  assert.deepEqual([used.turn, used.players[0].mana, used.players[0].maxMana], [2, 2, 1])
  assert.equal(used.players[0].graveyard.at(-1).instanceId, token.instanceId)
  assert.throws(() => applyBattleAction(used, 0, playToken))
  assert.equal(turn.players[0].mana, 1)
})

test('선공을 지정하지 않은 대전은 시드에 따라 양쪽이 선공하며 같은 시드로 재현된다', () => {
  const openingStates = [44, 45].map(seed => createBattle(pair, { seed }))

  assert.deepEqual(openingStates.map(state => state.startingPlayer).sort(), [0, 1])
  for (const opening of openingStates) {
    assert.deepEqual(createBattle(pair, { seed: opening.seed }), opening)

    const playing = applyBattleAction(applyBattleAction(opening, 0, keep), 1, keep)
    const secondPlayer = 1 - playing.active

    assert.equal(playing.active, opening.startingPlayer)
    assert.equal(playing.players[secondPlayer].hand.at(-1).cardId, MANA_TOKEN_ID)
  }
})

test('하수인 비용·개별 ID·빈칸과 소환 턴 공격 제한', () => {
  let state = start()
  const player = state.players[0]
  const recruit = player.hand.find(c => c.cardId === 'emp-recruit')
  const summon = { type: 'summon', instanceId: recruit.instanceId, slot: 3 }

  assert.throws(() => applyBattleAction(state, 0, { ...summon, slot: BATTLE_RULES.BOARD_SLOTS }))
  state = applyBattleAction(state, 0, summon)
  assert.equal(state.players[0].board[3].instanceId, recruit.instanceId)
  assert.equal(state.players[0].mana, 0)
  assert.ok(!legalBattleActions(state, 0).some(a => a.type === 'attack'))
  state = applyBattleAction(applyBattleAction(state, 0, pass), 1, pass)
  assert.ok(!legalBattleActions(state, 0).some(a => a.type === 'summon' && a.slot === 3))

  const attack = { type: 'attack', attackerId: recruit.instanceId, target: 'hero' }

  state = applyBattleAction(state, 0, attack)
  assert.equal(state.players[1].health, state.players[1].maxHealth - 1)
  assert.throws(() => applyBattleAction(state, 0, attack))
})

function unit(id, attack, health, tags) {
  return { instanceId: id, cardId: 'emp-recruit', attack, health, maxHealth: health, tags, summonedTurn: 0, attacked: false }
}

test('도발·은신, 치명상을 입은 방어자의 반격과 공격자 흡혈', () => {
  const state = start()

  state.players[0].health = state.players[1].health = 20
  state.players[0].board[2] = unit(100, 3, 2, ['stealth', 'lifesteal'])
  state.players[1].board[5] = unit(101, 2, 2, ['taunt', 'lifesteal'])
  state.players[1].board[0] = unit(102, 1, 1, ['taunt', 'stealth'])

  const attacks = legalBattleActions(state, 0).filter(a => a.type === 'attack')

  assert.deepEqual(attacks, [{ type: 'attack', attackerId: 100, target: 101 }])

  const after = applyBattleAction(state, 0, attacks[0])

  assert.deepEqual(after.players.map(p => p.health), [22, 20])
  assert.deepEqual(after.players.map(p => p.graveyard.at(-1).instanceId), [100, 101])
  assert.deepEqual([after.players[0].board[2], after.players[1].board[5]], [null, null])
  assert.equal(state.players[0].board[2].health, 2)
})

test('도발 무시는 해당 하수인의 공격에만 적용되며 은신·연결·속공 판정과 함께 동작한다', t => {
  const card = { ...officialCardsById.get('emp-recruit'), id: 'test-ignores-taunt', ignoresTaunt: true }

  t.after(registerBattleTestCard(card))
  const state = start()
  const attacker = { ...unit(100, 3, 4, []), cardId: card.id }
  const ally = unit(101, 3, 4, [])
  const taunt = unit(102, 1, 4, [COMBAT_TAGS.TAUNT])
  const ordinary = unit(103, 1, 4, [])
  const hidden = unit(104, 1, 4, [COMBAT_TAGS.STEALTH])

  state.players[0].board.splice(0, 2, attacker, ally)
  state.players[1].board.splice(0, 3, taunt, ordinary, hidden)

  const targets = source => legalBattleActions(state, 0).flatMap(action =>
    action.type === BATTLE_ACTION.ATTACK && action.attackerId === source.instanceId ? [action.target] : [])

  assert.deepEqual(targets(attacker), [taunt.instanceId, ordinary.instanceId, HERO_TARGET])
  assert.deepEqual(targets(ally), [taunt.instanceId])
  const attack = { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: HERO_TARGET }
  const next = applyBattleAction(state, 0, attack)

  assert.equal(next.players[1].health, state.players[1].health - attacker.attack)
  attacker.links = [ordinary.instanceId]
  assert.deepEqual(targets(attacker), [ordinary.instanceId])
  delete attacker.links
  attacker.summonedTurn = state.turn
  attacker.tags.push(COMBAT_TAGS.RUSH)
  assert.deepEqual(targets(attacker), [taunt.instanceId, ordinary.instanceId])
})

test('은신 무시는 해당 하수인의 공격 대상에만 적용되고 도발 무시와 함께 설정할 수 있다', t => {
  const recruit = officialCardsById.get('emp-recruit')
  const card = { ...recruit, id: 'test-ignores-stealth', ignoresStealth: true }
  const both = { ...card, id: 'test-ignores-stealth-and-taunt', ignoresTaunt: true }

  t.after(registerBattleTestCard(card))
  t.after(registerBattleTestCard(both))
  const state = start()
  const attacker = { ...unit(100, 3, 4, []), cardId: card.id }
  const ally = unit(101, 3, 4, [])
  const hidden = unit(102, 1, 4, [COMBAT_TAGS.STEALTH])
  const ordinary = unit(103, 1, 4, [])

  state.players[0].board.splice(0, 2, attacker, ally)
  state.players[1].board.splice(0, 2, hidden, ordinary)

  const targets = source => legalBattleActions(state, 0).flatMap(action =>
    action.type === BATTLE_ACTION.ATTACK && action.attackerId === source.instanceId ? [action.target] : [])

  assert.deepEqual(targets(attacker), [hidden.instanceId, ordinary.instanceId, HERO_TARGET])
  assert.deepEqual(targets(ally), [ordinary.instanceId, HERO_TARGET])
  assert.deepEqual(targetCandidates(state, 0, attacker.instanceId, EFFECT_TARGET.CHOSEN_ENEMY_UNIT), [ordinary.instanceId])

  const next = applyBattleAction(state, 0, { type: BATTLE_ACTION.ATTACK, attackerId: attacker.instanceId, target: hidden.instanceId })

  assert.equal(next.players[1].board[0].health, hidden.health - attacker.attack)
  assert.ok(next.players[1].board[0].tags.includes(COMBAT_TAGS.STEALTH))

  hidden.tags.push(COMBAT_TAGS.TAUNT)
  assert.deepEqual(targets(attacker), [hidden.instanceId])
  assert.deepEqual(targets(ally), [ordinary.instanceId, HERO_TARGET])
  attacker.cardId = both.id
  assert.deepEqual(targets(attacker), [hidden.instanceId, ordinary.instanceId, HERO_TARGET])
})

test('소환 턴의 속공·돌진, 보호막과 영웅 격파', () => {
  const state = start()
  const attacker = unit(100, 3, 4, ['rush', 'stealth'])

  attacker.summonedTurn = state.turn
  state.players[0].board[0] = attacker
  state.players[1].board[0] = unit(101, 2, 1, ['shield'])

  const attack = { type: 'attack', attackerId: 100, target: 'hero' }

  assert.throws(() => applyBattleAction(state, 0, attack))

  const after = applyBattleAction(state, 0, { ...attack, target: 101 })

  assert.deepEqual(after.players.map(p => p.board[0].health), [2, 1])
  assert.deepEqual(after.players[1].board[0].tags, [])
  assert.deepEqual(after.players[0].board[0].tags, ['rush'])
  attacker.tags.push('charge')
  state.players[1].health = 2

  const won = applyBattleAction(state, 0, attack)

  assert.deepEqual(won.result, { winner: 0, reason: 'hero-defeated' })
  assert.deepEqual(legalBattleActions(won, 1), [])
})

test('양쪽이 턴을 넘기는 한 판에서 손패 초과·마나 상한·탈진 종료', () => {
  let state = start()
  let burned = false
  let turns = 0

  while (!state.result && turns++ < BATTLE_RULES.TURN_LIMIT) {
    const next = applyBattleAction(state, state.active, pass)
    const player = next.players[next.active]

    assert.ok(player.hand.length <= BATTLE_RULES.HAND_LIMIT)
    assert.ok(player.mana <= BATTLE_RULES.MANA_LIMIT)

    const before = state.players[next.active]

    if (before.deck.length && before.hand.length === BATTLE_RULES.HAND_LIMIT) {
      assert.equal(player.graveyard.at(-1).instanceId, before.deck.at(-1).instanceId)
      burned = true
    }
    if (!before.deck.length) {
      assert.equal(player.fatigue, before.fatigue + 1)
      assert.equal(player.health, Math.max(0, before.health - player.fatigue))
    }
    state = next
  }
  assert.ok(burned)
  // With no cards played, the second player's larger opening hand exhausts their deck first.
  assert.equal(state.turn, 68)
  assert.deepEqual(state.result, { winner: 0, reason: 'fatigue' })
})

test('실제 덱으로 가능한 행동만 선택해 영웅 격파까지 재현한다', () => {
  function play() {
    let state = start()

    while (!state.result) {
      const owner = state.pendingSummon?.controller ?? state.active
      const actions = legalBattleActions(state, owner)
      const attack = actions.find(a => a.type === 'attack' && a.target === 'hero')
        ?? actions.find(a => a.type === 'attack')
      const summon = actions.find(a => a.type === 'summon')
      const placement = actions.find(a => a.type === 'place-summon')

      state = applyBattleAction(state, owner, placement ?? attack ?? summon ?? pass)
    }

    return state
  }

  const final = play()

  assert.equal(final.result.reason, 'hero-defeated')
  assert.deepEqual(play(), final)
})

test('프리셋 덱의 전투 진입과 잘못된 덱 거부', () => {
  for (const deck of decks) {
    const playerDeck = playableOfficialHeroes.some(hero => hero.id === deck.heroId) ? deck : pair[0]
    const state = createBattle([playerDeck, deck], { seed: 7 })
    const copies = state.players.flatMap(p => [...p.deck, ...p.hand])

    assert.equal(new Set(copies.map(c => c.instanceId)).size, copies.length)
  }
  assert.throws(() => createBattle([{ ...pair[0], cards: [] }, pair[1]]), /Invalid battle deck/)
  assert.throws(() => createBattle([{ ...pair[0], heroId: pair[1].heroId }, pair[1]]), /Invalid battle deck/)
})

test('턴 제한과 항복은 즉시 경기를 종료한다', () => {
  const state = start()

  state.turn = BATTLE_RULES.TURN_LIMIT

  const draw = applyBattleAction(state, state.active, pass)

  assert.equal(draw.turn, BATTLE_RULES.TURN_LIMIT)
  assert.deepEqual(draw.result, { winner: null, reason: 'turn-limit' })

  const lost = applyBattleAction(state, 1, { type: 'surrender' })

  assert.deepEqual(lost.result, { winner: 0, reason: 'surrender' })
  assert.throws(() => applyBattleAction(lost, 0, pass))
})
