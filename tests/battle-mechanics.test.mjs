import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_RULES, COMBAT_TAGS } from '../src/constants/battle/rules.ts'
import { dealDamage } from '../src/game/battle/combat/damage.ts'
import { DAMAGE_KIND, STATUS } from '../src/constants/battle/mechanics.ts'
import { STAT } from '../src/constants/battle/stats.ts'
import { decks } from '../src/data/index.ts'
import { playableOfficialHeroes } from '../src/data/heroes/index.ts'
import { leaveBoard } from '../src/game/battle/board/zones.ts'
import { placeUnit } from '../src/game/battle/board/board.ts'
import { revealUnit } from '../src/game/battle/board/concealment.ts'
import { refreshAuras } from '../src/game/battle/board/auras.ts'
import { cardsById, officialCards, registerBattleCards } from '../src/data/cards/index.ts'
import { refreshProjects } from '../src/game/battle/projects.ts'
import { addStatus } from '../src/game/battle/board/status.ts'
import { applyBattleAction, createBattle, legalBattleActions, previewBattleAction } from '../src/game/battle/index.ts'
import { battleCards } from '../src/game/battle/cardCatalog.ts'
import { runEffects } from '../src/game/battle/resolution/runEffects.ts'
import { drawCards } from '../src/game/battle/turn/drawCards.ts'
import { expectedUnitStats } from '../src/locales/battleAbility.ts'
import { scenario, addUnit } from './scenario.mjs'

function play(state, instanceId = state.players[0].hand[0].instanceId, slot) {
  const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === instanceId
    && (slot === undefined || candidate.slot === slot))

  assert.ok(action)

  return applyBattleAction(state, 0, action)
}

function pass(state) {
  return applyBattleAction(state, state.active, { type: 'end-turn' })
}

test('카스투노바 대공은 자신이 놓일 칸이 있으면 출전하고 조건을 충족한 만큼 부활시킨다', () => {
  for (const [openSlots, healing, candidates, revived] of [
    [0, 12, 2, 0], [1, 12, 2, 0], [2, 12, 2, 1], [3, 12, 2, 2], [3, 12, 1, 1], [2, 12, 0, 0], [2, 11, 2, 0],
  ]) {
    const state = scenario('bloodline-grand-duke')
    const player = state.players[0]
    const duke = player.hand[0]
    const label = `빈 칸 ${openSlots}, 회복 ${healing}, 무덤 후보 ${candidates}`

    for (let i = openSlots; i < BATTLE_RULES.BOARD_SLOTS; i++) addUnit(state, 0, 'emp-recruit')
    player.stats[STAT.HERO_HEALING] = healing
    player.graveyard = Array.from({ length: candidates }, () => ({
      cardId: 'bloodline-herald', instanceId: state.nextInstanceId++,
    }))

    const action = legalBattleActions(state, 0).find(candidate => candidate.instanceId === duke.instanceId)
    assert.equal(Boolean(action), openSlots > 0, label)
    if (!action) continue

    let next = applyBattleAction(state, 0, action)
    while (next.pendingSummon) {
      const placement = legalBattleActions(next, 0).find(candidate => candidate.type === 'place-summon')
      assert.ok(placement, label)
      next = applyBattleAction(next, 0, placement)
    }

    assert.ok(next.players[0].board.some(unit => unit?.instanceId === duke.instanceId), label)
    assert.equal(next.players[0].graveyard.length, candidates - revived, label)
    assert.equal(next.players[0].board.filter(unit => unit?.cardId === 'bloodline-herald').length, revived, label)
  }
})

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

test('프리셋 덱 대전이 합법 행동만으로 종료되고 카드 ID와 전장 상태가 일관된다', () => {
  for (const [index, deck] of decks.entries()) {
    const player = playableOfficialHeroes.some(hero => hero.id === deck.heroId) ? deck : decks[0]
    const seed = 44
    const pair = deck.playerPresetId ? [decks[0], deck] : [player, decks[(index + 1) % decks.length]]
    let state = createBattle(pair, { seed })
    let sequence = seed + index

    for (const owner of [0, 1]) state = applyBattleAction(state, owner, { type: 'mulligan', replace: [] })

    for (let step = 0; !state.result; step++) {
      assert.ok(step < 1800, deck.id)

      const owner = state.pendingChoice?.owner ?? state.pendingSummon?.controller ?? state.active
      const actions = legalBattleActions(state, owner).filter(action => action.type !== 'surrender')
      const candidates = actions.length > 1 ? actions.filter(action => action.type !== 'end-turn') : actions

      sequence = (Math.imul(1664525, sequence) + 1013904223) >>> 0
      state = applyBattleAction(state, owner, candidates[sequence % candidates.length])
      if (state.pendingChoice || state.pendingSummon) {
        assert.equal(state.pendingChoice?.owner ?? state.pendingSummon.controller, 0)
        continue
      }

      const entries = state.players.flatMap(player => [
        ...player.deck, ...player.hand, ...player.graveyard, ...player.exile, ...(player.project ? [player.project] : []),
        ...player.board.flatMap(unit => unit ? [unit, ...(unit.equipment ?? [])] : []),
      ])

      assert.equal(new Set(entries.map(entry => entry.instanceId)).size, entries.length, deck.id)
      for (const unit of state.players.flatMap(player => player.board).filter(Boolean)) {
        assert.ok(Number.isFinite(unit.attack) && unit.health <= unit.maxHealth, deck.id)
        if (!state.result) assert.ok(unit.health > 0, deck.id)
      }
    }
  }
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

test('영웅 10명의 능력을 사용하고 비용과 턴당 사용 한도를 확인한다', () => {
  for (const hero of playableOfficialHeroes) {
    const deck = decks.find(candidate => candidate.heroId === hero.id)
    const state = scenario('emp-recruit', [deck, deck])
    const ally = addUnit(state, 0, 'emp-guard')

    ally.health--
    addUnit(state, 1, 'emp-recruit')

    const actions = legalBattleActions(state, 0).filter(action => action.type === 'hero-power')

    assert.ok(actions.length, hero.id)
    for (const action of actions) {
      let done = applyBattleAction(state, 0, action)

      while (done.pendingSummon || done.pendingChoice) {
        done = applyBattleAction(done, 0, legalBattleActions(done, 0)[0])
      }
      assert.equal(done.players[0].mana, 10 - hero.power.cost, hero.id)
      assert.equal(done.players[0].stats.heroPowerUses, 1)
      assert.ok(!legalBattleActions(done, 0).some(action => action.type === 'hero-power'))
      assert.equal(pass(pass(done)).players[0].powerUsed, false)
    }
  }
})

test('소급 프로젝트는 착수 시점에 보상을 한 번만 지급하고 완료 뒤에도 자리를 차지한다', () => {
  const state = scenario('principia-master-plan')
  const player = state.players[0]

  player.stats.technologyProgressGained = 3
  player.hand.push({ cardId: 'emp-haran-hellscape', instanceId: state.nextInstanceId++ })

  const done = play(state)
  const owner = done.players[0]

  assert.equal(owner.project.progress, 3)
  assert.equal(owner.project.completed, true)
  assert.equal(owner.hand.filter(entry => entry.cardId === 'principia-utility-drone').length, 2)
  assert.ok(legalBattleActions(done, 0).every(action => action.type !== 'start-project'))
  assert.equal(pass(pass(done)).players[0].hand.filter(entry => entry.cardId === 'principia-utility-drone').length, 2)
})

test('지옥도는 착수할 때 덱에서 하수인 한 장을 가져오며 하수인이 없어도 착수할 수 있다', () => {
  for (const unitIds of [[], ['emp-recruit', 'emp-haran']]) {
    const state = scenario('emp-haran-hellscape')
    const spellId = 'emp-martial-training'

    state.players[0].deck = [spellId, ...unitIds].map(cardId => ({ cardId, instanceId: state.nextInstanceId++ }))

    const player = play(state).players[0]

    assert.equal(player.project.cardId, 'emp-haran-hellscape')
    assert.equal(player.project.completed, false)
    assert.equal(player.hand.length, Number(unitIds.length > 0))
    assert.equal(player.deck.length, Math.max(1, unitIds.length))
    assert.equal(player.deck[0].cardId, spellId)
    if (player.hand.length) assert.ok(unitIds.includes(player.hand[0].cardId))
  }
})

test('프로젝트는 완료 효과의 대상 선택 뒤 교체하고 착수형 후속 프로젝트는 진행도 0에서 시작한다', t => {
  const base = cardsById.get('tower-grand-thesis')
  const second = { ...base, id: 'test-second-project', effects: [],
    project: { stat: STAT.ENEMY_DAMAGE_DEALT, goal: 40, grantTagsToFriendlyUnits: ['rush'] } }
  const first = { ...base, id: 'test-first-project',
    effects: [{ trigger: 'onProjectComplete', type: 'buff', target: 'chosenFriendlyUnit', targetKey: 'ally', attack: 2 }],
    project: { stat: STAT.ENEMY_DAMAGE_DEALT, goal: 20, nextProjectId: second.id, grantTagsToFriendlyUnits: ['taunt'] } }

  t.after(registerBattleCards([first, second]))
  const setup = scenario(first.id)
  const unit = addUnit(setup, 0, 'emp-recruit')

  setup.players[0].stats[STAT.ENEMY_DAMAGE_DEALT] = 5
  const state = play(setup)
  const player = state.players[0]
  const firstInstance = player.project.instanceId

  player.stats[STAT.ENEMY_DAMAGE_DEALT] += 30
  refreshProjects(state)
  runEffects(state)

  assert.equal(player.project.cardId, first.id)
  assert.ok(player.board[0].tags.includes('taunt'))
  assert.equal(player.board[0].attack, unit.attack)

  const choice = legalBattleActions(state, 0).find(action => action.type === 'select-effect' && action.choices.ally === unit.instanceId)
  assert.ok(choice)
  const next = applyBattleAction(state, 0, choice)
  const owner = next.players[0]

  assert.equal(owner.board[0].attack, unit.attack + 2)
  assert.ok(!owner.board[0].tags.includes('taunt') && owner.board[0].tags.includes('rush'))
  assert.equal(owner.project.cardId, second.id)
  assert.notEqual(owner.project.instanceId, firstInstance)
  assert.equal(owner.project.progress, 0)
  owner.stats[STAT.ENEMY_DAMAGE_DEALT] += 2
  refreshProjects(next)
  assert.equal(owner.project.progress, 2)
  assert.equal(owner.project.completed, false)
  assert.equal(owner.mana, player.mana)
})

test('한 번에 여러 프로젝트 목표를 넘으면 순서대로 한 번씩 완료하고 다른 통계는 새로 집계한다', t => {
  const base = { ...cardsById.get('tower-grand-thesis'), effects: [] }
  const third = { ...base, id: 'test-project-three', project: { stat: STAT.HERO_HEALING, goal: 5 } }
  const second = { ...base, id: 'test-project-two',
    project: { stat: STAT.ENEMY_DAMAGE_DEALT, retroactive: true, goal: 60, nextProjectId: third.id } }
  const first = { ...base, id: 'test-project-one', project: { stat: STAT.ENEMY_DAMAGE_DEALT, goal: 20, nextProjectId: second.id } }

  t.after(registerBattleCards([first, second, third]))
  const state = play(scenario(first.id))
  const player = state.players[0]

  player.stats[STAT.ENEMY_DAMAGE_DEALT] = 65
  player.stats[STAT.HERO_HEALING] = 8
  refreshProjects(state)
  runEffects(state)

  assert.equal(player.project.cardId, third.id)
  assert.equal(player.project.progress, 0)
  player.stats[STAT.HERO_HEALING] += 5
  refreshProjects(state)
  runEffects(state)

  assert.equal(player.project.completed, true)
  assert.deepEqual(state.history.filter(event => event.kind === 'projectComplete').map(event => event.source.id),
    [first.id, second.id, third.id])
})

test('도시 미궁은 착수 뒤 손에서 낸 정체불명 카드만 세고 완료 시 빈 마나 수정과 전투 중 공격력 보정을 한 번 얻는다', () => {
  const city = 'principia-city-labyrinth'
  const tome = 'principia-infi-forbidden-tome'
  const yokai = 'principia-unleashed-yokai'
  const recruit = 'emp-recruit'
  const [recruitAttack, tomeAttack, yokaiAttack] = [recruit, tome, yokai].map(cardId => cardsById.get(cardId).attack)
  const yokaiDefinition = cardsById.get(yokai)
  let state = play(scenario(tome))

  function playFromHand(cardId) {
    const instanceId = state.nextInstanceId++

    state.players[0].hand.push({ cardId, instanceId })
    state = play(state, instanceId)
  }

  playFromHand(city)
  assert.equal(state.players[0].project.progress, 0)

  placeUnit(state, 0, 1, { cardId: tome, instanceId: state.nextInstanceId++ })
  revealUnit(state, 0, state.players[0].board[1])
  placeUnit(state, 1, 0, { cardId: tome, instanceId: state.nextInstanceId++ })
  playFromHand(recruit)
  assert.equal(state.players[0].project.progress, 0)

  state.players[0].mana = 6
  playFromHand(yokai)
  assert.equal(state.players[0].project.progress, 1)
  assert.equal(state.players[0].project.completed, false)
  assert.deepEqual(state.players[0].board.filter(Boolean).map(unit => unit.attack), [tomeAttack, tomeAttack, recruitAttack, yokaiAttack])

  state.players[0].mana = 7
  const previousMaxMana = state.players[0].maxMana

  playFromHand(tome)
  assert.equal(state.players[0].project.progress, 2)
  assert.equal(state.players[0].project.completed, true)
  assert.equal(state.players[0].maxMana, previousMaxMana + 1)
  assert.equal(state.players[0].mana, 1)
  assert.deepEqual(state.players[0].board.filter(Boolean).map(unit => unit.attack),
    [tomeAttack + 1, tomeAttack + 1, recruitAttack, yokaiAttack + 1, tomeAttack + 1])
  assert.equal(state.players[1].board[0].attack, tomeAttack)
  assert.equal(expectedUnitStats(state, 0, yokaiDefinition).attack, yokaiAttack + 1)
  assert.equal(expectedUnitStats(state, 1, yokaiDefinition).attack, yokaiAttack)

  state = pass(pass(state))
  const maxManaAfterTurnStart = state.players[0].maxMana

  state.players[0].mana = 6
  playFromHand(yokai)
  assert.deepEqual(state.players[0].board.map(unit => unit.attack),
    [tomeAttack + 1, tomeAttack + 1, recruitAttack, yokaiAttack + 1, tomeAttack + 1, yokaiAttack + 1])
  assert.equal(state.players[0].maxMana, maxManaAfterTurnStart)
  assert.equal(state.history.filter(entry => entry.kind === 'projectComplete').length, 1)
})

test('도시 미궁은 마나 수정이 상한에 도달해도 완료되며 마나를 충전하지 않는다', () => {
  let state = play(scenario('principia-city-labyrinth'))
  const cardId = 'principia-unleashed-yokai'

  state.players[0].maxMana = BATTLE_RULES.MANA_LIMIT
  for (let index = 0; index < 2; index++) {
    const instanceId = state.nextInstanceId++

    state.players[0].mana = 6
    state.players[0].hand.push({ cardId, instanceId })
    state = play(state, instanceId)
  }

  assert.equal(state.players[0].project.completed, true)
  assert.equal(state.players[0].maxMana, BATTLE_RULES.MANA_LIMIT)
  assert.equal(state.players[0].mana, 0)
})

test('중독은 해당 진영의 턴 시작에 현재 중첩만큼 피해를 주고 한 중첩씩 소모된다', () => {
  let state = scenario('neutral-missile')
  const opponent = state.players[1]
  const startingHealth = opponent.health
  const sourceId = state.players[0].hand[0].instanceId
  const unit = addUnit(state, 1, 'emp-recruit')
  unit.statuses = {}
  unit.health = unit.maxHealth = 10

  addStatus(opponent.statuses, STATUS.POISON, 0, sourceId, 2, 1)
  addStatus(opponent.statuses, STATUS.POISON, 0, sourceId, 1, 5)
  addStatus(unit.statuses, STATUS.POISON, 0, sourceId, 3)
  assert.equal(opponent.statuses.poison.duration, null)

  for (const [index, totalDamage] of [3, 5, 6].entries()) {
    state = pass(state)
    const player = state.players[1]
    const minion = player.board[0]

    assert.equal(player.health, startingHealth - totalDamage)
    assert.equal(minion.health, 10 - totalDamage)
    assert.equal(player.statuses.poison?.stacks, [2, 1, undefined][index])
    assert.equal(minion.statuses.poison?.stacks, [2, 1, undefined][index])

    state = pass(state)
    assert.equal(state.players[1].health, startingHealth - totalDamage)
    assert.equal(state.players[1].board[0].health, 10 - totalDamage)
  }
})

test('독성의 연명은 중독된 적에게만 사용하여 중첩을 하나 추가하고 한 장을 뽑는다', () => {
  const state = scenario('suwume-prolong')
  const victim = addUnit(state, 1, 'emp-recruit')
  addUnit(state, 1, 'emp-recruit')
  const source = state.players[0].hand[0]
  const playActions = () => legalBattleActions(state, 0).filter(action => action.instanceId === source.instanceId)

  assert.deepEqual(playActions(), [])

  victim.statuses = {}
  addStatus(victim.statuses, STATUS.POISON, 0, source.instanceId, 2)
  assert.equal(playActions().length, 1)

  const drawn = state.players[0].deck.at(-1)
  const done = play(state)

  assert.equal(done.players[1].board[0].statuses.poison.stacks, 3)
  assert.equal(done.players[1].board[1].statuses?.poison, undefined)
  assert.deepEqual(done.players[0].hand, [drawn])
})

test('스우메의 분신은 양쪽 모두 위치 선택 없이 소환되고 추가 드로우와 등장 효과를 처리한다', () => {
  for (const owner of [0, 1]) {
    const state = scenario('emp-recruit')
    const player = state.players[owner]
    const ally = addUnit(state, owner, 'emp-recruit')
    const extra = { cardId: 'emp-recruit', instanceId: state.nextInstanceId++ }
    const fragment = { cardId: 'suwume-fragment', instanceId: state.nextInstanceId++ }

    state.deferOpponentChoices = true
    player.hand = []
    player.deck = [extra, fragment]
    drawCards(state, owner, 1)
    runEffects(state)

    const summoned = player.board.find(unit => unit?.instanceId === fragment.instanceId)

    assert.equal(state.pendingSummon, null)
    assert.ok(summoned)
    assert.deepEqual(player.hand, [extra])
    assert.equal(ally.statuses[STATUS.POISON].stacks, 1)
    assert.equal(summoned.statuses[STATUS.LIFESTEAL].applier, 1 - owner)
  }
})

test('사도의 독계는 덱 또는 무덤에서 두 후보 중 한 장을 찾고 후보가 없으면 한 장 뽑는다', () => {
  const searches = [
    { zone: 'deck', cardId: 'suwume-god' },
    { zone: 'graveyard', cardId: 'suwume-serpentia' },
    { zone: 'deck', cardId: 'emp-recruit', fallback: true },
  ]

  for (const { zone, cardId, fallback } of searches) {
    const state = scenario('suwume-apostle-omen')
    const player = state.players[0]
    const target = { cardId, instanceId: state.nextInstanceId++ }
    const decoy = { cardId: 'emp-guard', instanceId: state.nextInstanceId++ }

    player.deck = []
    player[zone].push(target)
    if (!fallback) player.deck.push(decoy)

    const resolved = play(state)

    assert.deepEqual(resolved.players[0].hand, [target])
    assert.equal(resolved.players[0][zone].some(card => card.instanceId === target.instanceId), false)
    assert.equal(resolved.players[0].deck.length, fallback ? 0 : 1)
  }
})

test('폭독은 하수인이 죽을 때 남아 있는 중독 중첩만큼 조종자에게 피해를 준다', () => {
  const state = scenario('suwume-burst')
  const victim = addUnit(state, 1, 'emp-recruit')

  victim.statuses = { poison: { applier: 0, sourceId: 1, stacks: 3, duration: null } }

  const done = play(state)

  assert.equal(done.players[1].health, state.players[1].health - 3)
  assert.equal(done.players[1].board[0], null)
  assert.equal(done.players[1].graveyard.at(-1).instanceId, victim.instanceId)
})

test('세리아 출전 직후 연결된 신병은 2/3이 되고 곧바로 2피해를 준다', () => {
  const state = scenario('seria-goddess')
  const recruit = addUnit(state, 0, 'emp-recruit')
  const summoned = play(state)
  const [ally, seria] = summoned.players[0].board

  assert.deepEqual(ally.links, [seria.instanceId])
  assert.deepEqual([ally.attack, ally.health, ally.maxHealth], [2, 3, 3])
  assert.deepEqual([seria.attack, seria.maxHealth], [5, 9])

  const attacked = applyBattleAction(summoned, 0, { type: 'attack', attackerId: recruit.instanceId, target: 'hero' })

  assert.equal(attacked.players[1].health, summoned.players[1].health - 2)
})

test('세리아 출전 후 적과 연결된 아군도 즉시 강화되며 세리아가 죽으면 강화가 해제된다', () => {
  const state = scenario('seria-duel-web')
  const seria = addUnit(state, 0, 'seria-goddess', ['taunt'])
  const ally = addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const guard = addUnit(state, 1, 'emp-guard')

  seria.health = 1

  const web = legalBattleActions(state, 0).find(action => action.type === 'cast'
    && action.choices.ally === ally.instanceId && action.choices.enemy === enemy.instanceId)
  const linked = applyBattleAction(state, 0, web)
  const linkedAlly = linked.players[0].board[1]

  assert.deepEqual([linkedAlly.attack, linkedAlly.maxHealth], [2, 3])
  assert.deepEqual([linked.players[1].board[0].attack, linked.players[1].board[0].maxHealth], [1, 2])

  const after = applyBattleAction(pass(linked), 1, { type: 'attack', attackerId: guard.instanceId, target: seria.instanceId })
  const survivingAlly = after.players[0].board[1]

  assert.equal(after.players[0].board[0], null)
  assert.deepEqual(survivingAlly.links, [enemy.instanceId])
  assert.deepEqual([survivingAlly.attack, survivingAlly.health, survivingAlly.maxHealth], [1, 2, 2])
})

test('연결은 원래 대상이 죽는 피해도 분산하고 사망한 하수인의 연결을 제거한다', () => {
  const state = scenario('neutral-missile')
  const guard = addUnit(state, 1, 'emp-guard')
  const ally = addUnit(state, 1, 'emp-guard')

  guard.links = [ally.instanceId]
  ally.links = [guard.instanceId]

  const action = legalBattleActions(state, 0).find(action => action.choices?.['effects/0'] === guard.instanceId)
  const spread = applyBattleAction(state, 0, action)

  assert.deepEqual(spread.players[1].board.slice(0, 2).map(unit => unit.health), [3, 3])
  guard.health = 1

  const lethal = applyBattleAction(state, 0, action)

  assert.equal(lethal.players[1].board[0], null)
  assert.equal(lethal.players[1].board[1].health, 3)
  assert.deepEqual(lethal.players[1].board[1].links, [])
})

test('연결은 피해를 균등하게 나누고 현재 생명력과 화면 칸 순서로 나머지를 배정한다', () => {
  const state = scenario('neutral-missile')
  const target = addUnit(state, 1, 'emp-guard')
  const leftAlly = addUnit(state, 1, 'emp-guard')
  const rightAlly = addUnit(state, 1, 'emp-guard')
  const indirect = addUnit(state, 1, 'emp-guard')
  const enemy = addUnit(state, 0, 'emp-guard')

  target.links = [rightAlly.instanceId, leftAlly.instanceId]
  leftAlly.links = [target.instanceId, indirect.instanceId]
  rightAlly.links = [target.instanceId, enemy.instanceId]
  indirect.links = [leftAlly.instanceId]
  enemy.links = [rightAlly.instanceId]
  target.health = 2
  leftAlly.health = leftAlly.maxHealth = 5
  rightAlly.health = 3
  rightAlly.maxHealth = 6

  function hit(amount, change = () => {}, spread = true, recipient = target) {
    const next = structuredClone(state)

    change(next.players[1].board)
    dealDamage(next, 0, enemy.instanceId, recipient.instanceId, amount, DAMAGE_KIND.EFFECT, spread)

    return [...next.players[1].board.slice(0, 4), next.players[0].board[0]].map(unit => unit.health)
  }

  assert.deepEqual(hit(1), [2, 4, 3, 4, 4])
  assert.deepEqual(hit(2), [2, 4, 2, 4, 4])
  assert.deepEqual(hit(3), [1, 4, 2, 4, 4])
  assert.deepEqual(hit(5), [1, 3, 1, 4, 4])
  assert.deepEqual(hit(1, board => { board[2].health = 5 }), [2, 4, 5, 4, 4])
  assert.deepEqual(hit(1, board => { board[0].health = board[0].maxHealth = 6 }), [5, 5, 3, 4, 4])
  assert.deepEqual(hit(2, undefined, true, rightAlly), [1, 5, 2, 4, 4])
  assert.deepEqual(hit(2, board => { board[0].tags.push(COMBAT_TAGS.SHIELD) }), [2, 5, 3, 4, 4])
  assert.deepEqual(hit(2, undefined, false), [0, 5, 3, 4, 4])
})

test('황금검은 장비 개별 ID별로 영웅 직접 공격을 세고 세 번째 공격에 승리한다', () => {
  const state = scenario('neutral-golden-sword-gehenna')
  const unit = addUnit(state, 0, 'emp-recruit')
  let done = play(state)

  for (let count = 1; count <= 3; count++) {
    done = applyBattleAction(done, 0, { type: 'attack', attackerId: unit.instanceId, target: 'hero' })
    assert.equal(done.players[0].board[0].equipment[0].heroAttackCount, count)
    if (count < 3) done = pass(pass(done))
  }

  assert.deepEqual(done.result, { winner: 0, reason: 'gehenna-victory' })
})

test('손으로 퇴각시킨 하수인은 다시 출전할 때 같은 ID로 기본 능력치와 상태를 받는다', () => {
  const state = scenario('neutral-retreat')
  const unit = addUnit(state, 0, 'emp-recruit')

  unit.health = 1
  unit.statuses = { poison: { stacks: 2, duration: 2, applier: 1, sourceId: 99 } }

  const retreat = play(state)
  const deployed = play(retreat, unit.instanceId, 3).players[0].board[3]

  assert.equal(deployed.instanceId, unit.instanceId)
  assert.equal(deployed.health, unit.maxHealth)
  assert.ok(!deployed.statuses?.poison)
})

test('임시 유폐는 상대의 다음 복귀 시점까지 기다린 뒤 원래 칸과 개별 ID를 복원한다', () => {
  const state = scenario('hanna-vanishing-trick')
  const unit = addUnit(state, 1, 'emp-recruit')
  const exiled = play(state)

  assert.equal(exiled.players[1].exile[0].instanceId, unit.instanceId)
  assert.equal(exiled.players[1].board[0], null)

  const first = pass(exiled)
  const returned = pass(pass(first))

  assert.equal(first.players[1].board[0], null)
  assert.equal(returned.players[1].board[0].instanceId, unit.instanceId)
  assert.equal(returned.players[1].exile.length, 0)
  assert.ok(legalBattleActions(returned, 1).some(action => action.attackerId === unit.instanceId))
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

test('진화한 요괴는 같은 ID로 손에 돌아오며 비용을 지불할 수 있으면 강제로 출전한다', () => {
  const state = scenario('neutral-missile')
  const unit = addUnit(state, 1, 'principia-escaped-yokai-subject')

  unit.health = 1
  state.players[1].maxMana = 9

  const killed = play(state)
  const entry = killed.players[1].hand.find(card => card.instanceId === unit.instanceId)

  assert.equal(entry.cardId, 'principia-starving-yokai-subject')

  const next = pass(killed)

  assert.ok(next.players[1].board.some(card => card?.instanceId === unit.instanceId && card.cardId === entry.cardId))
  assert.ok(next.players[1].mana < next.players[1].maxMana)
})
