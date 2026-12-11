import assert from 'node:assert/strict'
import test from 'node:test'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { placeUnit } from '../../src/game/battle/board/board.ts'
import { refreshAuras } from '../../src/game/battle/board/auras.ts'
import { dealDamage } from '../../src/game/battle/combat/damage.ts'
import { targetCandidates } from '../../src/game/battle/effects/targets.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { plays } from '../helpers/actions.mjs'

test('면역 오라는 다른 오라와 함께 적용되고 범위를 벗어나면 면역만 사라진다', () => {
  const familiar = 'bloodline-rose-familiar'
  const provider = { ...cardsById.get('emp-recruit'), id: 'test-immunity-aura', auras: [
    { type: 'stat', attack: 2, target: 'allFriendlyUnits' },
    { type: 'grantTag', tag: 'immune', target: 'rightFriendlyUnit' },
    { type: 'damageReduction', reduction: 1, target: 'adjacentAllies' },
    { type: 'stat', attack: 1, target: 'allFriendlyUnits' },
  ] }
  const state = scenario('emp-recruit', undefined, [provider])
  const player = state.players[0]
  player.heroId = 'hero-natalia'
  placeUnit(state, 0, 0, { cardId: provider.id, instanceId: state.nextInstanceId++ })
  placeUnit(state, 0, 1, { cardId: familiar, instanceId: state.nextInstanceId++ })
  const unit = player.board[1]
  const attack = unit.attack

  for (let i = 0; i < 3; i++) {
    refreshAuras(state)
    assert.ok(unit.tags.includes('immune'))
    assert.ok(unit.tags.includes('rush'))
    assert.equal(unit.attack, attack + 3)
    assert.equal(unit.damageReduction, 1)
  }

  player.board[3] = player.board[0]
  player.board[0] = null
  refreshAuras(state)
  assert.ok(!unit.tags.includes('immune'))
  assert.ok(unit.tags.includes('rush'))
  assert.equal(unit.attack, attack + 3)
})

test('면역은 직접 지정만 제한하고 광역 피해와 중독, 전투 피해를 허용한다', () => {
  const spell = { ...cardsById.get('emp-volley'), id: 'test-immune-effects', effects: [
    { trigger: 'onPlay', type: 'damage', target: 'allEnemyUnits', amount: 2 },
    { trigger: 'onPlay', type: 'applyStatus', target: 'allEnemyUnits', status: 'poison', stacks: 1 },
  ] }
  const state = scenario(spell.id, undefined, [spell])
  const target = addUnit(state, 1, 'krapadila-cardinal-abraham', ['immune'])

  assert.deepEqual(targetCandidates(state, 0, 0, 'chosenAnyEnemyUnit'), [])

  const next = applyBattleAction(state, 0, plays(state)[0])
  const after = next.players[1].board[0]

  assert.equal(after.health, target.health - 2)
  assert.equal(after.statuses?.poison?.stacks ?? 0, 1)
  assert.equal(dealDamage(next, 0, 0, after.instanceId, 1, 'combat'), 1)
})

test('면역은 무작위 피해와 연결로 분배된 피해를 받는다', () => {
  const spell = { ...cardsById.get('neutral-missile'), id: 'test-random-damage', effects: [
    { trigger: 'onPlay', type: 'damage', target: 'randomEnemyUnit', amount: 2 },
  ] }
  const state = scenario(spell.id, undefined, [spell])
  const target = addUnit(state, 1, 'krapadila-cardinal-abraham', ['immune'])
  const next = applyBattleAction(state, 0, plays(state)[0])
  const hit = next.players[1].board[0]

  assert.equal(hit.health, target.health - 2)
  const linked = addUnit(next, 1, 'emp-guard')

  linked.links = [hit.instanceId]
  hit.links = [linked.instanceId]
  dealDamage(next, 0, 0, linked.instanceId, 2)
  assert.equal(hit.health, target.health - 3)
})

test('직접 선택한 하수인이 면역을 얻으면 후속 효과가 차단된다', () => {
  const chosen = { trigger: 'onPlay', target: 'chosenFriendlyUnit', targetKey: 'ally' }
  const spell = { ...cardsById.get('emp-command'), id: 'test-chosen-immunity', effects: [
    { ...chosen, type: 'grantTag', tag: 'immune' },
    { ...chosen, type: 'buff', attack: 4 },
    { ...chosen, type: 'buff', attack: 1, includeImmune: true },
  ] }
  const state = scenario(spell.id, undefined, [spell])
  const ally = addUnit(state, 0, 'emp-guard')
  const next = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(next.players[0].board[0].attack, ally.attack)
  assert.deepEqual(targetCandidates(next, 0, 0, chosen.target), [])
})

test('면역 하수인은 자신의 효과를 받는다', () => {
  const source = { ...cardsById.get('emp-recruit'), id: 'test-grant-immunity', effects: [
    { trigger: 'onPlay', type: 'grantTag', target: 'self', tag: 'immune' },
    { trigger: 'onPlay', type: 'buff', target: 'self', attack: 4 },
  ] }
  const state = scenario(source.id, undefined, [source])
  const next = applyBattleAction(state, 0, plays(state)[0])

  assert.equal(next.players[0].board[0].attack, source.attack + 4)
})

test('광역 피해는 은신과 면역을 포함하고 보호막과 죽음 효과를 한 번 처리한다', () => {
  const state = scenario('emp-volley')
  const enemy = state.players[1]
  const dead = addUnit(state, 1, 'bloodline-coffin-keeper', ['stealth'])
  const shielded = addUnit(state, 1, 'emp-recruit', ['shield'])
  const immune = addUnit(state, 1, 'emp-guard', ['immune'])

  dead.health = 1
  enemy.health = 20

  const after = applyBattleAction(state, 0, plays(state)[0]).players[1]

  assert.equal(after.health, 20)
  assert.equal(after.board.filter(unit => unit?.cardId === 'bloodline-rose-familiar').length, 2)
  assert.deepEqual(after.graveyard.at(-1), { cardId: dead.cardId, instanceId: dead.instanceId })
  assert.equal(after.board[1].health, shielded.health)
  assert.ok(!after.board[1].tags.includes('shield'))
  assert.equal(after.board[2].health, immune.health - 3)
})
