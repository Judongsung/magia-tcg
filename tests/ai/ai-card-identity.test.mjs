import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { applyBattleAction, legalBattleActions } from '../../src/game/battle/index.ts'
import { addCardStatBonus, cardStatBonus } from '../../src/game/battle/board/statModifiers.ts'
import { searchCard, searchGroups } from '../../src/game/battle/effects/cards/searchCard.ts'
import { conditionsMet, matchesCard } from '../../src/game/battle/resolution/conditions.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { definitionIndex, definitionTable } from '../../scripts/ai-training/policy/definitions.ts'
import { ATTACK_COLUMNS, entityInputs } from '../../scripts/ai-training/policy/entities.ts'
import { stateDictionary } from '../../scripts/ai-training/policy/observation.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const munak = officialCards.find(card => card.id === 'emp-munak')
const twin = { ...munak, id: 'test-munak-twin' }
const tutor = officialCards.find(card => card.id === 'emp-munak-left-hand')
const search = tutor.effects[0]
const definitions = definitionIndex(definitionTable([...officialCards, twin], officialHeroes))
const vocabulary = stateDictionary(undefined, true)

function position() {
  const state = scenario(tutor.id, undefined, [twin])
  const player = state.players[0]

  state.active = 0
  player.mana = tutor.cost
  player.powerUsed = true
  player.deck = []

  return state
}

function entry(state, card) {
  return { cardId: card.id, instanceId: state.nextInstanceId++ }
}

function input(state) {
  const { candidates } = policyActions(state, 0)

  return entityInputs(state, 0, candidates, ATTACK_COLUMNS, true, definitions, vocabulary).entities
}

function cast(state) {
  const actions = legalBattleActions(state, 0).filter(a => a.type === 'cast')

  assert.equal(actions.length, 1)

  return applyBattleAction(state, 0, actions[0])
}

test('동일 사양의 다른 카드는 문악의 왼손 대상이 되지 않아 빈 덱에서 탈진한다', () => {
  const state = position()
  const player = state.players[0]

  player.health = 1
  player.graveyard = [entry(state, munak)]
  const before = input(state)
  const found = cast(state)

  assert.equal(found.players[0].hand[0].cardId, munak.id)
  assert.equal(found.result, null)
  player.graveyard[0].cardId = twin.id
  assert.equal(cast(state).result.reason, 'fatigue')
  assert.notDeepEqual(input(state).edges, before.edges)
})

test('덱 순서를 숨기면서 강화된 개체가 어느 검색 대상인지 구분한다', () => {
  const state = position()
  const player = state.players[0]

  player.deck = [entry(state, munak), entry(state, twin)]
  addCardStatBonus(player.deck[0], { attack: 2, health: 1 })
  const before = input(state)

  assert.equal(cardStatBonus(cast(state).players[0].hand[0]).attack, 2)
  player.deck.reverse()
  assert.deepEqual(input(state), before)
  player.deck[0].cardId = munak.id
  player.deck[1].cardId = twin.id
  assert.notDeepEqual(input(state).state, before.state)
  assert.equal(cardStatBonus(cast(state).players[0].hand[0]), undefined)
})

test('검색 대상 수량, 영역 우선순위와 통합 검색을 구분한다', () => {
  const state = position()
  const player = state.players[0]
  const groups = effect => [...searchGroups(state, player, effect)].map(group => group.map(card => card.instanceId))
  const grave = entry(state, munak)
  const deck = [entry(state, munak), entry(state, munak)]
  const snapshots = []

  for (const count of [0, 1, 2]) {
    player.deck = deck.slice(0, count)
    assert.equal(groups(search).flat().length, count)
    snapshots.push(JSON.stringify(input(state).state))
  }
  assert.equal(new Set(snapshots).size, 3)
  player.graveyard = [grave]
  const deckIds = deck.map(card => card.instanceId)

  assert.deepEqual(groups(search), [deckIds, [grave.instanceId]])
  assert.deepEqual(groups({ ...search, fromZones: ['graveyard', 'deck'] }), [[grave.instanceId], deckIds])
  assert.deepEqual(groups({ ...search, combineSearchZones: true }), [[...deckIds, grave.instanceId]])
})

test('간접 참조, 효과별 역할, 일괄 개명과 소환 이력의 식별 관계를 보존한다', () => {
  function rules(a, b) {
    const effects = [
      { type: 'destroy', filter: { cardId: a } },
      { type: 'buff', filter: { cardId: b } },
    ]
    const cards = [{ ...munak, id: a }, { ...twin, id: b }, { id: 'middle', effects },
      { id: 'source', effects: [{ type: 'createCard', cardId: 'middle' }] }]
    const table = definitionTable(cards, [])
    const source = table.records.find(row => row.id === 'source')

    return source.features.map(([i, value]) => [JSON.parse(table.columns[i]), value])
  }
  const original = rules(munak.id, twin.id)
  const renamed = rules('renamed-a', 'renamed-b')
  const reverse = new Map([['renamed-a', munak.id], ['renamed-b', twin.id]])

  assert.deepEqual(JSON.parse(JSON.stringify(renamed), (_, value) => reverse.get(value) ?? value), original)
  assert.notDeepEqual(rules(twin.id, munak.id), original)

  const state = position()
  const player = state.players[0]
  const conditions = [{ type: 'gameStat', stat: 'unitsSummoned', cardId: munak.id, min: 1 }]

  player.summonedByCard = { [munak.id]: 1 }
  const before = input(state)
  assert.ok(conditionsMet(state, 0, conditions))
  player.summonedByCard = { [twin.id]: 1 }
  assert.ok(!conditionsMet(state, 0, conditions))
  assert.notDeepEqual(input(state).state, before.state)
})

test('출처 한 장만 제외하는 검색과 종류 전체를 제외하는 검색을 구분한다', () => {
  const state = position()
  const player = state.players[0]
  const source = entry(state, munak)
  const other = entry(state, munak)

  player.graveyard = [source, other]
  searchCard.apply({ state, owner: 0, source, effect: { ...search, excludeSource: true }, result: {} })
  assert.equal(player.hand.at(-1).instanceId, other.instanceId)
  assert.deepEqual(player.graveyard, [source])
  assert.equal(matchesCard(munak, { excludeCardId: munak.id }), false)
  assert.equal(matchesCard(twin, { excludeCardId: munak.id }), true)
})

test('장착 개체를 구분하고 상대 비공개 정보는 무시한다', () => {
  const state = position()
  const a = addUnit(state, 0, 'emp-guard')
  const b = addUnit(state, 0, 'emp-guard')
  const hidden = addUnit(state, 1, munak.id)
  const gear = entry(state, officialCards.find(card => card.equip))

  hidden.concealedCost = munak.cost
  a.equipment = [gear]
  const before = input(state)
  hidden.cardId = twin.id
  state.players[1].hand[0].cardId = twin.id
  state.players[1].deck[0].cardId = twin.id
  assert.deepEqual(input(state), before)
  delete a.equipment
  b.equipment = [gear]
  assert.notDeepEqual(input(state).edges, before.edges)
})
