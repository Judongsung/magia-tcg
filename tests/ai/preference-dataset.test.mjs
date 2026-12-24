import assert from 'node:assert/strict'
import test from 'node:test'
import { decks } from '../../src/catalog/index.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { createSimulationBattle } from '../../src/game/battle/setup/setup.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { classify } from '../../scripts/ai-training/reinforcement/preference/dataset/classify.ts'
import { caseId, fingerprint } from '../../scripts/ai-training/reinforcement/preference/dataset/format.ts'
import { restorePosition } from '../../scripts/ai-training/reinforcement/preference/dataset/position.ts'

const attack = (attackerId, target) => ({ action: { type: 'attack', attackerId, target } })
const play = (type, instanceId, slot) => ({ action: { type, instanceId, slot } })
const pick = (id, display) => ({
  action: { type: 'cast', instanceId: 32, choices: { selection: id } },
  displays: new Map([['selection', display]]),
})

test('두 행동의 비교 유형과 태그는 선택 방향에 의존하지 않는다', () => {
  const face = attack(1, 'hero')
  const strike = attack(1, 7)
  const summon = play('summon', 2, 1)
  for (const [left, right, expected] of [
    [face, strike, 'attack-target'], [strike, attack(2, 7), 'attacker'],
    [strike, summon, 'attack-timing'], [summon, play('summon', 2, 4), 'placement'],
    [summon, play('summon', 3, 1), 'card-selection'], [face, play('end-turn'), 'end-turn'],
    [play('hero-power'), summon, 'hero-power'], [play('mana-token', 61), summon, 'mana-token'],
  ]) {
    assert.equal(classify(left, right).kind, expected)
    assert.deepEqual(classify(left, right), classify(right, left))
  }
  assert.ok(classify(face, strike).tags.includes('hero-vs-unit'))
  assert.ok(classify(attack(1, 7), pick(9, { kind: 'target' })).tags.includes('cast'))
})

test('동일 효과의 대상 변경, 선택지 변경, 복수 선택과 동시 배치 변경을 구분한다', () => {
  for (const [display, kind] of [
    [{ kind: 'target' }, 'effect-target'],
    [{ kind: 'option' }, 'effect-option'],
    [{ kind: 'discard', multiple: { key: 'batch' } }, 'multiple-choice'],
  ]) {
    const left = pick(1, display), right = pick(2, display)
    assert.equal(classify(left, right).kind, kind)
    Object.assign(left.action, { type: 'summon', slot: 1 })
    Object.assign(right.action, { type: 'summon', slot: 2 })
    assert.equal(classify(left, right).kind, 'combined-choice')
    assert.ok(classify(left, right).tags.includes(kind))
  }
})

test('결과 없이 전장을 복원하고 후보 순서·상태·카탈로그가 다르면 중단한다', () => {
  const pair = decks.slice(0, 2)
  const roster = new Map(pair.map(d => [d.id, d]))
  const prefix = [0, 1].map(owner => ({ owner, action: { type: 'mulligan', replace: [] } }))
  prefix.push({ owner: 0, action: { type: 'end-turn' } })
  let state = createSimulationBattle(pair, 44, 0)
  for (const entry of prefix) state = applyBattleAction(state, entry.owner, entry.action)
  const actions = policyActions(state, 1).candidates.map(c => c.action)
  assert.ok(actions.length > 1)
  const raw = { deckIds: pair.map(d => d.id), seed: 44, step: prefix.length + 1, startingPlayer: 0,
    prefix, owner: 1, turn: state.turn, actions, original: 0, alternative: 1, stateHash: fingerprint(state) }
  raw.id = caseId('test', raw)
  assert.equal(raw.id, caseId('test', { ...raw, original: 1, alternative: 0 }))
  const position = JSON.parse(JSON.stringify(raw))
  const restored = restorePosition(position, roster, 'test')
  assert.deepEqual(restored.state, state)
  assert.deepEqual(restored.candidates.map(c => c.action), actions)
  assert.throws(() => restorePosition(position, roster, 'changed'))
  assert.throws(() => restorePosition({ ...position, actions: [...position.actions, actions[0]] }, roster, 'test'))
  assert.throws(() => restorePosition({ ...position, seed: 45 }, roster, 'test'))
})
