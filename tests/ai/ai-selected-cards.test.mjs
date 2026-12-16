import assert from 'node:assert/strict'
import test from 'node:test'
import { scenario, addUnit } from '../helpers/scenario.mjs'
import { battleCards } from '../../src/game/battle/cards/cardCatalog.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { encodeCandidates, POLICY_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { compileCards } from '../../scripts/ai-training/policy/cardEncoder.ts'
import { cardSelections, CARD_ROLES } from '../../scripts/ai-training/policy/selectedCards.ts'

function inputs(state) {
  const { candidates } = policyActions(state, 0)
  const selected = cardSelections()
  const baseline = encodeCandidates(state, 0, candidates)
  assert.deepEqual(encodeCandidates(state, 0, candidates, POLICY_VERSION, selected), baseline)

  return { cards: selected.cards, groups: selected.groups }
}

test('같은 능력치의 나그네와 2인조 나그네를 부활시킬 때 등장 효과가 보인다', () => {
  const state = scenario('emp-desperate-resistance')
  state.players[0].graveyard = ['emp-nagne', 'emp-nagne-duo'].map(cardId => ({ instanceId: state.nextInstanceId++, cardId }))
  const { cards, groups } = inputs(state)
  const rows = new Set(groups.filter(([, role]) => role === 'grave').flatMap(([, , indices]) => indices))
  assert.equal(rows.size, 2)
  assert.equal(cards.filter(c => c['when.onEnter.summon']).length, 1)
  assert.ok(groups.some(([, role, indices]) => role === 'grave' && indices.length === 2))
})

test('버릴 카드의 효과, 강화된 사본과 장비 수치를 반영하고 이름과 ID는 전달하지 않는다', () => {
  const state = scenario('krapadila-flame-awakening')
  const ids = ['neutral-insight', 'krapadila-dragon-revelation', 'principia-heavy-plating', 'principia-modular-frame',
    'emp-nagne', 'emp-nagne']
  for (const cardId of ids) state.players[0].hand.push({ cardId, instanceId: state.nextInstanceId++ })
  state.players[0].hand.at(-1).statModifiers = [{ attack: 1, health: 1 }]
  const { cards, groups } = inputs(state)
  assert.ok(groups.some(([, role]) => role === 'hand'))
  assert.ok(cards.some(c => c.equipHealth === 3 && c.equipAttack === 0))
  assert.ok(cards.some(c => c.equipHealth === 1 && c.equipAttack === 1))
  assert.ok(cards.some(c => c.attack === 2 && c.currentAttack === 3))
  assert.ok(cards.some(c => c.attack === 2 && c.currentAttack === 2))
  assert.ok(ids.every(id => !JSON.stringify(cards).includes(id)))
  const selected = cardSelections()
  for (const id of ids.slice(0, 2)) selected.add(0, 'hand', battleCards(state).get(id))
  assert.notDeepEqual(selected.cards[0], selected.cards[1])
})

test('상대 정체불명 하수인과 손패, 덱 순서, 난수는 선택 카드 입력에 유출되지 않는다', () => {
  const state = scenario('emp-recruit')
  addUnit(state, 0, 'emp-recruit')
  const unit = addUnit(state, 1, 'emp-nagne')
  unit.concealedCost = 3
  const before = inputs(state)
  assert.ok(before.groups.some(([, role]) => role === 'enemy'))
  unit.cardId = 'emp-nagne-duo'
  unit.attack = 9
  state.players[1].hand[0].cardId = 'emp-nagne-duo'
  state.randomState++
  for (const player of state.players) player.deck.reverse()
  assert.deepEqual(inputs(state), before)
})

test('역할마다 별도로 평균하며 카드별 변환은 평균이 같은 서로 다른 조합을 구분한다', () => {
  const selected = { cards: [{ a: 1 }, { b: 1 }, { a: 1, b: 1 }, {}],
    groups: [[0, 'hand', [0, 1]], [1, 'hand', [1, 0]], [2, 'hand', [2, 3]], [3, 'grave', [0]]] }
  const spec = { roles: CARD_ROLES, columns: ['a', 'b'], bias: [0], weights: [1, -1],
    projection: CARD_ROLES.map(role => role === 'grave' ? -1 : 1) }
  for (const method of ['before', 'after']) {
    const encode = compileCards({ ...spec, method }, 1)
    const rows = encode(selected, 5)
    assert.deepEqual(rows[0], rows[1])
    assert.equal(rows[0][0] > rows[2][0], method === 'after')
    assert.ok(rows[3][0] < 0)
    assert.equal(rows[4], undefined)
    assert.throws(() => encode(undefined, 5), /Missing selected/)
  }
})
