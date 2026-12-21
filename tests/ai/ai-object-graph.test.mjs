import assert from 'node:assert/strict'
import test from 'node:test'
import { officialCards, officialHeroes } from '../../src/catalog/index.ts'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { definitionIndex } from '../../scripts/ai-training/policy/definitions.ts'
import { ATTACK_COLUMNS, entityInputs, entityOptions } from '../../scripts/ai-training/policy/entities.ts'
import { stateDictionary } from '../../scripts/ai-training/policy/observation.ts'
import { OBJECT_EDGE_TYPES } from '../../scripts/ai-training/policy/spatial.ts'
import { objectTable } from '../../scripts/ai-training/policy/objects/templates.ts'
import { addUnit, scenario } from '../helpers/scenario.mjs'

const table = objectTable(officialCards, officialHeroes, false)
const catalog = definitionIndex(table)
const dictionary = stateDictionary(undefined, true, true)
const clue = 'neutral-clue-record'
const tutor = 'association-arakin-call'
const target = 'association-arakin'

function encode(state, candidates = policyActions(state, state.active).candidates) {
  return entityInputs(state, state.active, candidates, ATTACK_COLUMNS, true, catalog, dictionary)
}

function fields(entities, token) {
  const values = entities.state.find(([i]) => i === token)?.[1] ?? []
  const out = {}
  for (let i = 0; i < values.length; i += 2) out[dictionary.columns[values[i]]] = values[i + 1]

  return out
}

function links(entities, source, type) {
  return entities.edges.filter(([a, , k]) => a === source && OBJECT_EDGE_TYPES[k] === type).map(([, b]) => b)
}

function offer() {
  const state = scenario(clue)
  state.active = 1
  state.deferOpponentChoices = true
  state.randomState = 3700111
  const instanceId = state.nextInstanceId++
  state.players[1].hand = [{ cardId: clue, instanceId }]
  state.players[1].mana = 5
  state.players[1].deck = []

  return applyBattleAction(state, 1, { type: 'cast', instanceId })
}

test('단서 기록이 제시한 서치 카드는 남은 장수 0, 우선 영역, 후순위 영역, 강화 사본을 구별한다', () => {
  const state = offer()
  const own = state.players[1]
  const card = () => ({ cardId: target, instanceId: state.nextInstanceId++ })
  const { entities: empty } = encode(state)
  const [source, , token] = empty.refs[2]
  const id = i => table.records[empty.definitions[i] - 1]?.id
  assert.equal(id(source), clue)
  assert.equal(id(token), tutor)
  const [kind] = links(empty, token, 'references')
  assert.equal(id(kind), target)
  assert.equal(fields(empty, kind)['species/deckCount'], 1)
  assert.equal(fields(empty, token)['search/0/empty=true'], 1)
  own.graveyard.push(card())
  const { entities: grave } = encode(state)
  assert.deepEqual(links(grave, grave.refs[2][2], 'primary'), grave.zones[3].slice(-1))
  own.deck.push(card(), { ...card(), costAdjustment: -1 }, { ...card(), costAdjustment: -1 })
  const { entities: deck } = encode(state)
  const pick = deck.refs[2][2]
  const primary = links(deck, pick, 'primary')
  assert.equal(primary.length, 3)
  assert.equal(new Set(primary).size, 2)
  assert.deepEqual(links(deck, pick, 'fallback'), deck.zones[3].slice(-1))
  assert.equal(fields(deck, pick)['search/0/modified'], 3)
  assert.equal(fields(deck, links(deck, pick, 'references')[0])['species/deckCount'], 4)
  own.deck.reverse()
  assert.deepEqual(encode(state).entities, deck)
  const next = applyBattleAction(state, 1, policyActions(state, 1).candidates[2].action)
  const after = encode(next).entities
  assert.ok(!after.tokens.some(t => t[ATTACK_COLUMNS.indexOf('offer')]))
  assert.equal(links(after, after.zones[2][0], 'primary').length, 3)
})

test('상대 패·덱·비공개 소환 이력은 같은 관찰로 남고 상대의 잔여 수량은 미상이다', () => {
  const state = scenario(tutor)
  state.active = 0
  const enemy = state.players[1]
  const hidden = addUnit(state, 1, 'emp-guard')
  hidden.concealedCost = 2
  const known = addUnit(state, 1, target)
  const before = encode(state).entities
  const token = before.zones[1][enemy.board.indexOf(known) + 1]
  const [kind] = links(before, token, 'copyOf')
  assert.equal(fields(before, kind)['species/deckKnown=false'], 1)
  assert.equal(fields(before, kind)['species/deckCount'], undefined)
  hidden.cardId = target
  enemy.hand[0].cardId = target
  enemy.deck[0].cardId = target
  enemy.summonedByCard[target] = 7
  enemy.usedSummonKeys = ['secret']
  assert.deepEqual(encode(state).entities, before)
  assert.ok(dictionary.columns.every(name => !name.includes(target) && !name.includes(tutor)))
})

test('영웅 능력의 후속 선택은 영웅을 재사용하고 같은 역할의 대상 순서와 선택지를 유지한다', () => {
  const state = offer()
  state.pendingChoice.step.source = { instanceId: -2, cardId: state.players[1].heroId }
  const a = addUnit(state, 1, 'emp-guard')
  const b = addUnit(state, 1, 'emp-recruit')
  const choice = (first, second, option) => ({
    action: { type: 'select-effect', choices: { first, second, option, skipped: 'skip' } },
    displays: new Map([['first'], ['second'], ['option', { kind: 'option' }], ['skipped', { kind: 'card', multiple: {} }]]),
  })
  const { entities } = encode(state, [choice(a.instanceId, b.instanceId, 'x'), choice(b.instanceId, a.instanceId, 'y')])
  const [x, y] = entities.refs
  assert.equal(x[0], entities.zones[0][0])
  assert.equal(x.length, 5)
  assert.deepEqual(x.slice(2, 4), y.slice(2, 4).reverse())
  assert.notEqual(x[4], y[4])
})

test('동일 사양 사본은 이름을 일괄 변경해도 관계가 같고 지정 서치와 통합 서치는 구분된다', () => {
  function position(names, found, combined) {
    const [source, a, b] = names
    const cards = [
      { ...officialCards.find(card => card.id === tutor), id: source, effects: [
        { type: 'searchCard', trigger: 'onPlay', cardId: a, fromZones: ['deck', 'graveyard'],
          combineSearchZones: combined, to: 'hand', optionalTarget: true },
      ] },
      ...[a, b].map(id => ({ ...officialCards.find(card => card.id === target), id })),
    ]
    const state = scenario(source, undefined, cards)
    state.active = 0
    const player = state.players[0]
    player.deck = [{ instanceId: state.nextInstanceId++, cardId: found ? a : b }]
    player.graveyard = [{ instanceId: state.nextInstanceId++, cardId: a }]
    const defs = objectTable([...officialCards, ...cards], officialHeroes, false)
    const { candidates } = policyActions(state, 0)
    const { entities } = entityInputs(state, 0, candidates, ATTACK_COLUMNS, true, definitionIndex(defs), dictionary)

    return entities
  }
  const names = ['test-tutor', 'test-one', 'test-two']
  const a = position(names, true, false)
  const hand = a.zones[2][0]
  assert.equal(links(a, hand, 'primary').length, 1)
  assert.equal(links(a, hand, 'fallback').length, 1)
  assert.deepEqual(position(['renamed', 'z-other', 'a-other'], true, false), a)
  const miss = position(names, false, false)
  assert.deepEqual(links(miss, hand, 'primary'), miss.zones[3])
  assert.equal(links(position(names, true, true), hand, 'primary').length, 2)
})

test('카드 종류와 보정의 대상, 횟수 사용 이력을 원본 문자열 없이 연결한다', () => {
  const state = scenario('emp-emperor-martial')
  state.active = 0
  state.costModifiers = [{ owner: 0, modifier: { operation: 'add', amount: -1, filter: { cardId: target } } }]
  const before = encode(state).entities
  const [modifier] = links(before, 0, 'activeEffect')
  const [recipient] = links(before, modifier, 'references')
  assert.equal(table.records[before.definitions[recipient] - 1].id, target)
  state.players[0].usedSummonKeys.push('emp-emperor-arcane-phase')
  const after = encode(state).entities
  assert.equal(fields(after, after.zones[2][0])['once/0/used=true'], 1)
  assert.deepEqual(dictionary.columns.filter(name => table.records.some(r => name.includes(r.id))), [])
})

test('외부 사전으로 먼저 요청한 모델도 같은 형식으로 영웅 선택 순서와 중복을 보존한다', () => {
  const spec = { definitions: table, columns: ATTACK_COLUMNS, observation: { columns: [] },
    relations: { types: OBJECT_EDGE_TYPES } }
  const state = offer()
  const choices = { heal: 'friendlyHero', damage: 'hero', again: 'hero' }
  const candidates = [{ action: { type: 'select-effect', choices },
    displays: new Map(Object.keys(choices).map(key => [key, { kind: 'target' }])) }]
  const { entities } = entityInputs(state, 1, candidates, ...entityOptions(spec, catalog))
  const [self, enemy] = entities.zones.map(row => row[0])
  assert.deepEqual(entities.refs[0].slice(2), [self, enemy, enemy])
  assert.deepEqual(entityInputs(state, 1, candidates, ...entityOptions(spec)).entities, entities)
})

test('상대의 숨은 선택 출처와 지속 효과의 비공개 출처를 노출하지 않는다', () => {
  const state = offer()
  const step = state.pendingChoice.step
  step.context = { sourceOwner: 0 }
  step.source = { instanceId: state.nextInstanceId++, cardId: 'emp-guard', concealedCost: 2 }
  const grave = { cardId: 'emp-guard', instanceId: state.nextInstanceId++ }
  state.players[0].graveyard.push(grave)
  state.valueModifiers = [{ owner: 0, modifier: { value: 'unitAttack', amount: 1, side: 'friendly' },
    source: { ...grave, owner: 0, effectPath: 'effects/0', concealed: true } }]
  const first = encode(state).entities
  assert.equal(first.refs[0][0], -1)
  const [modifier] = links(first, first.zones[1][0], 'activeEffect')
  assert.deepEqual(links(first, modifier, 'references'), [])
  step.source.cardId = 'emp-recruit'
  assert.deepEqual(encode(state).entities, first)
})

test('적 장비와 연결의 보조 대상을 실제 사본에 연결한다', () => {
  const state = scenario('neutral-dismantle')
  state.active = 0
  const own = state.players[0]
  own.hand.push({ instanceId: state.nextInstanceId++, cardId: 'seria-hunting-thread' })
  addUnit(state, 0, 'emp-guard')
  const enemy = addUnit(state, 1, 'emp-recruit')
  enemy.equipment = [{ instanceId: state.nextInstanceId++, cardId: 'principia-heavy-plating' }]
  const { entities } = encode(state)
  const [dismantle, connect] = entities.zones[2]
  const host = entities.zones[1][1]
  const [gear] = links(entities, host, 'equipment')
  assert.deepEqual(links(entities, dismantle, 'destroy'), [gear])
  assert.ok(links(entities, connect, 'target').includes(host))
  const cast = policyActions(state, 0).candidates.find(c => c.action.instanceId === own.hand[0].instanceId)
  const pending = applyBattleAction(state, 0, cast.action)
  const next = encode(pending).entities
  const [source, , selected] = next.refs[0]
  assert.equal(table.records[next.definitions[source] - 1].id, 'neutral-dismantle')
  assert.deepEqual(links(next, host, 'equipment'), [selected])
})
