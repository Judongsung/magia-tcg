import assert from 'node:assert/strict'
import test from 'node:test'
import { remapResults, removeSubEffect } from '../../src/data/workshop/effects/resultLinks.ts'
import { validResultLinks } from '../../src/game/cards/resultReferences.ts'

const draw = { type: 'draw', amount: 1 }
const follow = { type: 'draw', amount: 1, resultRefs: { condition: { resultIndex: 0, field: 'drawnCards' } } }
const rows = [draw, draw, follow].map((rule, i) => ({ kind: 'triggered', id: String(i), rule }))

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
