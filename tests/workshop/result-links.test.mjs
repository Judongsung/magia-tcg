import assert from 'node:assert/strict'
import test from 'node:test'
import { remapResults, removeSubEffect } from '../../src/workshop/effects/resultLinks.ts'
import { validResultLinks } from '../../src/game/cards/resultReferences.ts'
import { validDefinitionEffects } from '../../src/game/cards/validateEffect.ts'

const draw = { type: 'draw', amount: 1 }
const follow = { type: 'draw', amount: 1, resultRefs: { condition: { resultIndex: 0, field: 'drawnCards' } } }
const rows = [draw, draw, follow].map((rule, i) => ({ kind: 'triggered', id: String(i), rule }))

test('피해량 참조의 태그 배율과 기존 고정 배율을 구분하고 잘못된 보정은 거부한다', () => {
  const tagged = { value: 'effectDamage', tag: 'undying-ember', base: 1 }
  const valid = (multiplier, action = { type: 'damage', target: 'enemyHero' }) =>
    validDefinitionEffects([draw, { ...action, resultRefs: { amount: { field: 'drawnCards', resultIndex: 0, multiplier } } }], 'effects')

  assert.ok(valid(tagged))
  assert.ok(valid(3))
  assert.ok(valid(-1, { type: 'changeMana' }))
  assert.ok(!valid(tagged, { type: 'draw' }))
  for (const multiplier of [null, {}, { ...tagged, base: -1 }, { ...tagged, base: 1.5 }, { ...tagged, tag: ' ' },
    { ...tagged, value: 'statusStacks' }, { ...tagged, other: true }]) {
    assert.ok(!valid(multiplier))
  }
})

test('reordering keeps the original producer and rejects forward or deleted references', () => {
  const [a, b, c] = rows
  const moved = remapResults(rows, [b, a, c])
  assert.equal(moved[2].rule.resultRefs.condition.resultIndex, 1)
  assert.ok(validResultLinks(moved.map(row => row.rule)))
  for (const next of [[c, a, b], [b, c]]) {
    assert.equal(validResultLinks(remapResults(rows, next).map(row => row.rule)), false)
  }
  assert.equal(validResultLinks(removeSubEffect([draw, draw, follow], 0)), false)
  assert.ok(validResultLinks(removeSubEffect([draw, draw, follow], 1)))
  assert.equal(follow.resultRefs.condition.resultIndex, 0)
})

test('result references reject mismatched triggers, unsupported outputs and invalid ranges', () => {
  assert.equal(validResultLinks([{ ...draw, trigger: 'onDeath' }, follow]), false)
  assert.equal(validResultLinks([draw, { ...follow, type: 'chooseOne' }]), false)
  for (const patch of [{ field: 'damageDealt' }, { min: 3, max: 2 }, { resultIndex: 0.5 }, { resultIndex: 1 }]) {
    assert.equal(validResultLinks([draw, { ...follow, resultRefs: { condition: { ...follow.resultRefs.condition, ...patch } } }]), false)
  }
})
