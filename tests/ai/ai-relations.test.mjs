import assert from 'node:assert/strict'
import test from 'node:test'
import { probeCards, probeRelation, probeState, relationQueries } from '../../scripts/ai-training/policy/relationProbe.ts'

const base = probeState()
const queries = [...relationQueries()]

function check(source, kind, target, zone = 'board') {
  const query = queries.find(q => q.source.id === source && q.kind === kind && q.zone === zone)
  const card = probeCards.find(c => c.id === target)
  assert.ok(query && card)

  return probeRelation(base, query, card)
}

test('관계 검사에서 오라 수혜자의 원래 수치만 입력하고 실제 기여로 정답을 정한다', () => {
  const applied = check('emp-pyeonggang', 'aura', 'emp-guard')
  const other = check('principia-production-supervisor', 'aura', 'emp-guard')
  assert.equal(applied.label, true)
  assert.equal(other.label, false)
  assert.deepEqual(applied.pair[1], other.pair[1])
  assert.equal(base.players[0].fatigue, 0)
  assert.ok(base.players[0].board.every(unit => !unit))
})

test('광역 강화와 공격 반응의 관계를 구분하고 적 비공개 하수인은 제외한다', () => {
  assert.equal(check('bloodline-red-procession', 'allFriendlyUnits', 'bloodline-coffin-keeper').label, true)
  assert.equal(check('bloodline-red-procession', 'allFriendlyUnits', 'seria-cocoon-sentinel').label, false)
  assert.equal(check('principia-engineer-heart-beat', 'attackEvent', 'principia-engineer-heart-neon').label, true)
  assert.equal(check('principia-engineer-heart-beat', 'attackEvent', 'emp-guard').label, false)
  assert.equal(check('hanna-trickster', 'chosenEnemyUnit', 'principia-doll-street'), undefined)
})

test('선택적 회수는 주문을 쓸 수 있는지와 별개로 해당 영역에 일치하는 카드가 있어야 한다', () => {
  for (const zone of ['graveyard', 'exile']) {
    assert.equal(check('bloodline-reinvitation', 'search', 'bloodline-natalia', zone).label, true)
    assert.equal(check('bloodline-reinvitation', 'search', 'bloodline-coffin-keeper', zone).label, false)
  }
})
