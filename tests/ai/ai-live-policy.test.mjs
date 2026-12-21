import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { PolicyDefinitionMismatch } from '../../scripts/ai-training/policy/definitions.ts'
import { bindLiveDefinitions, livePolicyScorer } from '../../scripts/ai-training/policy/livePolicy.ts'
import { policyScorer } from '../../scripts/ai-training/policy/strategy.ts'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { officialHeroesById } from '../../src/catalog/heroes/index.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const path = new URL('../../scripts/ai-training/baseline/e10.json.gz', import.meta.url)
const model = JSON.parse(gunzipSync(readFileSync(path)))
const frozen = model.context.entities.definitions
const noteId = 'tower-research-note'
const virgilId = 'hero-virgil'

test('발견에서 표시 정보에 카드 ID가 없어도 실제 후보별 정의를 읽고 선택 후 후보를 제거한다', () => {
  const score = livePolicyScorer(model)
  for (const cardId of ['neutral-clue-record', 'cult-enchanted-charm', 'neutral-open-catalogue']) {
    const state = scenario(cardId)
    state.active = 1
    state.deferOpponentChoices = true
    state.randomState = 3700111
    const instanceId = state.nextInstanceId++
    state.players[1].hand = [{ cardId, instanceId }]
    state.players[1].mana = 5
    const choice = applyBattleAction(state, 1, { type: 'cast', instanceId })
    const { candidates } = policyActions(choice, 1)
    const { entities } = score(choice, 1, candidates)
    const ids = candidates.map(c => Object.values(c.action.choices)[0])
    assert.equal(new Set(ids).size, 3)
    assert.deepEqual(entities.refs.map(([, , offer]) => frozen.records[entities.definitions[offer] - 1].id), ids)
    const next = applyBattleAction(choice, 1, candidates[2].action)
    assert.equal(next.players[1].hand[0].cardId, ids[2])
    const after = score(next, 1, policyActions(next, 1).candidates)
    const index = model.context.entities.columns.indexOf('offer')
    assert.ok(after.entities.tokens.every(row => !row[index]))
  }
})

function recorded(kind) {
  return frozen.records.filter(row => row.kind === kind).map(row => ({ id: row.id, ...structuredClone(row.rules) }))
}

function position(customCards = []) {
  const state = scenario(noteId, undefined, customCards)

  state.active = 0
  state.players[0].deck = []
  state.players[0].powerUsed = true

  return state
}

function evaluate(score, state) {
  const { candidates } = policyActions(state, 0)
  assert.ok(candidates.length > 1)

  return score(state, 0, candidates)
}

test('학습 당시 정의를 순서와 일러스트가 바뀐 채로 읽어도 기존 벡터를 정확히 복원한다', () => {
  const cards = new Map(recorded('card').reverse().map(card => [card.id, card]))
  const heroes = recorded('hero')
  cards.get(noteId).artUrl = 'different.webp'
  const bound = bindLiveDefinitions(model, cards, heroes)
  const table = bound.model.context.entities.definitions

  assert.deepEqual(table.records, frozen.records)
  assert.equal(table.weights, frozen.weights)
})

test('공식 데이터 변경 후에도 학습용 고정 사전은 그대로 유지한다', () => {
  const state = position()
  const live = livePolicyScorer(model)
  const note = officialCardsById.get(noteId)
  const amount = note.effects[0].amount
  const before = evaluate(live, state)
  const column = model.columns.indexOf('chosenDraw')

  try {
    note.effects[0].amount++
    const after = evaluate(live, state)

    assert.equal(after.rows[column], before.rows[column] + 1)
    assert.notDeepEqual(after.scores, before.scores)
    assert.throws(() => evaluate(policyScorer(model), state), PolicyDefinitionMismatch)
    note.effects[0].unsupported = true
    assert.throws(() => evaluate(live, state), /unknown rule column.*unsupported/)
  } finally {
    delete note.effects[0].unsupported
    note.effects[0].amount = amount
  }
  assert.deepEqual(evaluate(live, state).scores, before.scores)
})

test('카드 비용·효과량, 영웅 능력 및 간접 참조 변경을 갱신하고 원복한다', () => {
  const state = position()
  const score = livePolicyScorer(model)
  const read = () => evaluate(score, state).scores
  const note = officialCardsById.get(noteId)
  const hero = officialHeroesById.get(virgilId)
  const original = read()

  state.players[0].hand[0].cardId = 'tower-virgil'
  state.players[0].heroId = virgilId
  const related = read()
  const cost = note.cost
  const amount = note.effects[0].amount
  const powerCost = hero.power.cost

  try {
    note.cost++
    assert.notDeepEqual(read(), related)
    note.cost = cost
    note.effects[0].amount++
    assert.notDeepEqual(read(), related)
    note.effects[0].amount = amount
    assert.deepEqual(read(), related)
    hero.power.cost++
    assert.notDeepEqual(read(), related)
  } finally {
    note.cost = cost
    note.effects[0].amount = amount
    hero.power.cost = powerCost
  }
  assert.deepEqual(read(), related)
  assert.deepEqual(evaluate(score, position()).scores, original)
})

test('새 ID의 복제와 기존 경로의 효과 교체는 허용하고 미지원 열은 보이는 순간에만 거부한다', () => {
  const clone = { ...structuredClone(officialCardsById.get(noteId)), id: 'test-note' }
  const unknown = { ...clone, id: 'test-unknown', newMechanic: true }
  const state = position([clone, unknown])
  const [own, enemy] = state.players
  const score = livePolicyScorer(model)
  const read = () => evaluate(score, state).scores
  const baseline = read()

  enemy.deck[0].cardId = unknown.id
  enemy.hand[0].cardId = unknown.id
  assert.deepEqual(read(), baseline)
  const unit = addUnit(state, 1, 'emp-guard')
  unit.concealedCost = 2
  unit.cardId = unknown.id
  const concealed = read()
  unit.cardId = noteId
  assert.deepEqual(read(), concealed)
  enemy.board[0] = null

  own.hand[0].cardId = clone.id
  const copied = read()
  state.customCards[0].effects = structuredClone(officialCardsById.get('emp-recruit').effects)
  assert.notDeepEqual(read(), copied)
  own.hand[0].cardId = noteId
  own.opponentHandRevealed = true
  const unsupported = error => error instanceof PolicyDefinitionMismatch && /test-unknown.*newMechanic/.test(error.message)
  assert.throws(read, unsupported)
  own.opponentHandRevealed = false
  own.deck.push({ cardId: unknown.id, instanceId: state.nextInstanceId++ })
  assert.throws(read, unsupported)
  own.deck.pop()
  assert.deepEqual(read(), baseline)
})

test('기존 열의 가중치가 전부 0인 변경과 새 참조 경로를 구분해 보고한다', () => {
  const cards = new Map(recorded('card').map(card => [card.id, card]))
  const heroes = recorded('hero')
  const note = cards.get(noteId)
  const spec = model.context.entities
  const column = frozen.columns.indexOf(JSON.stringify(['value', ['card', 'cost']]))
  const weights = frozen.weights.slice()
  assert.ok(column >= 0)
  weights.fill(0, column * spec.width, (column + 1) * spec.width)
  const entities = { ...spec, definitions: { ...frozen, weights } }
  const checkpoint = { ...model, context: { ...model.context, entities } }

  note.cost++
  const { index } = bindLiveDefinitions(checkpoint, cards, heroes)
  assert.throws(() => index.card(note), /untrained rule column.*cost/)
  note.cost--
  note.effects[0].futureRule = true
  const changed = bindLiveDefinitions(model, cards, heroes).index
  assert.throws(() => changed.card(cards.get('tower-virgil')), /reference.*futureRule/)
  assert.throws(() => changed.hero(heroes.find(hero => hero.id === virgilId)), /reference.*futureRule/)
  assert.ok(changed.card(cards.get('emp-guard')) > 0)
  cards.delete(noteId)
  const missing = bindLiveDefinitions(model, cards, heroes).index
  assert.throws(() => missing.card(cards.get('tower-virgil')), /Unresolved card.*tower-research-note/)
  assert.ok(missing.card(cards.get('emp-guard')) > 0)
})

test('비공개 카드의 잘못된 값은 공개된 판단에만 영향을 주며 필드 삭제 후 복구된다', () => {
  const card = { ...officialCardsById.get(noteId), id: 'test-malformed', extra: undefined }
  const state = position([card])
  const score = livePolicyScorer(model)
  const read = () => evaluate(score, state).scores

  state.players[1].hand[0].cardId = card.id
  assert.deepEqual(read(), evaluate(livePolicyScorer(model), position()).scores)
  state.players[0].opponentHandRevealed = true
  for (const value of [undefined, NaN]) {
    state.customCards[0].extra = value
    assert.throws(read, error => error instanceof PolicyDefinitionMismatch && /Unsupported definition value/.test(error.message))
  }
  delete state.customCards[0].extra
  assert.ok(read().every(Number.isFinite))
})
