import assert from 'node:assert/strict'
import test from 'node:test'
import { BATTLE_RULES } from '../../src/constants/battle/rules.ts'
import { STAT } from '../../src/constants/battle/stats.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { revealUnit } from '../../src/game/battle/board/concealment.ts'
import { cardsById, registerBattleCards } from '../../src/game/cards/registry.ts'
import { refreshProjects } from '../../src/game/battle/projects/projects.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { runEffects } from '../../src/game/battle/resolution/runEffects.ts'
import { expectedUnitStats } from '../../src/locales/battleAbility.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { play, pass } from '../helpers/actions.mjs'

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

test('도시 미궁은 착수 뒤 손에서 낸 정체불명 카드만 세고 완료 시 빈 마나 수정만 한 번 얻는다', () => {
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
    [tomeAttack, tomeAttack, recruitAttack, yokaiAttack, tomeAttack])
  assert.equal(state.players[1].board[0].attack, tomeAttack)
  assert.equal(expectedUnitStats(state, 0, yokaiDefinition).attack, yokaiAttack)
  assert.equal(expectedUnitStats(state, 1, yokaiDefinition).attack, yokaiAttack)

  state = pass(pass(state))
  const maxManaAfterTurnStart = state.players[0].maxMana

  state.players[0].mana = 6
  playFromHand(yokai)
  assert.deepEqual(state.players[0].board.map(unit => unit.attack),
    [tomeAttack, tomeAttack, recruitAttack, yokaiAttack, tomeAttack, yokaiAttack])
  assert.equal(state.players[0].maxMana, maxManaAfterTurnStart)
  assert.equal(state.history.filter(entry => entry.kind === 'projectComplete').length, 1)
})

test('프로젝트의 공격력 보정은 조건에 맞는 기존 아군과 이후 소환되는 아군에게만 적용된다', () => {
  const project = { ...cardsById.get('principia-city-labyrinth'), id: 'test-project-attack',
    effects: [{ trigger: 'onProjectComplete', type: 'addValueModifier',
      modifier: { value: 'unitAttack', side: 'friendly', tag: 'unidentified', amount: 1 } }] }
  const unit = cardsById.get('principia-infi-forbidden-tome')
  const state = play(scenario(project.id, undefined, [project]))

  for (const owner of [0, 1]) placeUnit(state, owner, 0, { cardId: unit.id, instanceId: state.nextInstanceId++ })
  revealUnit(state, 0, state.players[0].board[0])
  const recruit = addUnit(state, 0, 'emp-recruit')
  const baseAttack = recruit.attack
  state.players[0].stats[project.project.stat] = project.project.goal
  refreshProjects(state)
  runEffects(state)

  assert.equal(state.players[0].board[0].attack, unit.attack + 1)
  assert.equal(recruit.attack, baseAttack)
  assert.equal(state.players[1].board[0].attack, unit.attack)
  assert.equal(expectedUnitStats(state, 0, unit).attack, unit.attack + 1)
  assert.equal(expectedUnitStats(state, 1, unit).attack, unit.attack)

  const next = pass(pass(state))
  const instanceId = next.nextInstanceId++
  next.players[0].mana = unit.cost
  next.players[0].hand.push({ cardId: unit.id, instanceId })

  assert.equal(play(next, instanceId).players[0].board[2].attack, unit.attack + 1)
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
