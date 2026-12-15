import assert from 'node:assert/strict'
import test from 'node:test'
import { localeFiles } from '#locale-files'
import { cardsById } from '../../src/game/cards/registry.ts'
import { resolveAbilityText } from '../../src/locales/abilityTemplate.ts'
import { getGameText } from '../../src/locales/index.ts'
import { DISCARD_AT_TURN_END_KEYWORD, KEYWORD_MARKS } from '../../src/constants/keywordMarks.ts'
import { cardKeywords } from '../../src/ui/shared/cards/hover/cardKeywords.ts'

const text = getGameText('ko')

test('연관 카드 이름은 현재 번역과 효과 데이터를 읽고 잘못된 참조는 거부한다', () => {
  const card = structuredClone(cardsById.get('association-executive-call'))
  const template = text.cardTemplates[card.id]
  const [first, second] = card.effects[0].cardIds
  const lookup = { ...text, cards: { ...text.cards, [first]: { name: '바뀐 이름' } } }
  card.effects[0].cardIds.reverse()

  const copy = resolveAbilityText(template, card, lookup, card.id)
  assert.deepEqual(copy.textParts.filter(part => part.cardId), [
    { cardId: second, name: '‘아라킨 린스테드’' }, { cardId: first, name: '‘바뀐 이름’' },
  ])
  const fixed = resolveAbilityText({ name: '', text: '{cards.emp-haran:card}' }, card, text, card.id)
  assert.equal(fixed.text, '‘검객 하란’')
  for (const value of ['{cards.missing:card}', '{effects.searchCard.cardIds:card}', '{cost:card}']) {
    assert.throws(() => resolveAbilityText({ name: '', text: value }, card, text, card.id), /association-executive-call.text/)
  }
})

function render(card, keywords = text.keywords) {
  const template = localeFiles[`./ko/cards/${card.faction}.json`][card.id]

  return resolveAbilityText(template, card, { keywords, cards: text.cards }, card.id)
}

test('피해·드로우 수치를 독립적으로 조정하고 효과 순서를 바꿔도 올바른 값을 표시한다', () => {
  const card = structuredClone(cardsById.get('bloodline-blood-oath'))

  card.effects.find(effect => effect.type === 'damage').amount = 4
  card.effects.find(effect => effect.type === 'draw').amount = 5
  card.effects.reverse()

  assert.equal(render(card).text, '내 영웅에게 4 피해를 주고 카드를 5장 뽑는다.')
})

test('독가시 번데기는 번역된 이름 대신 명시된 키워드 ID로 설명을 연결한다', () => {
  const card = cardsById.get('suwume-venom-bramble')
  const keywords = { ...text.keywords, poison: { ...text.keywords.poison, name: '독성' } }
  const copy = render(card, keywords)

  assert.equal(copy.text, '도발.\n피해를 받을 때 피해를 준 하수인에게 독성 1중첩을 부여한다.')
  assert.deepEqual(copy.keywordIds, ['taunt', 'poison'])
  assert.deepEqual(copy.textParts, [
    { keywordId: 'taunt', name: '도발' },
    '.\n피해를 받을 때 피해를 준 하수인에게 ',
    { keywordId: 'poison', name: '독성' },
    ' ', '1', '중첩을 부여한다.',
  ])
  assert.deepEqual(cardKeywords(card, text, ['taunt', 'shield']).map(keyword => keyword.id), ['taunt', 'poison', 'shield'])
  assert.deepEqual(resolveAbilityText({ name: '', text: '중독' }, card, { keywords, cards: text.cards }, card.id).keywordIds, [])
})

test('턴 종료 시 버려질 사본만 모래시계가 있는 설명을 기존 키워드 앞에 표시한다', () => {
  const card = cardsById.get('emp-guard')
  const normal = cardKeywords(card, text)
  const [notice, ...rest] = cardKeywords(card, text, [], true)

  assert.equal(notice.id, DISCARD_AT_TURN_END_KEYWORD)
  assert.ok(KEYWORD_MARKS[notice.id])
  assert.equal(notice.name, '턴 종료 시 버림')
  assert.deepEqual(rest, normal)
  assert.deepEqual(cardKeywords(card, text), normal)
  assert.ok(!cardKeywords(cardsById.get('cult-frenzied-festival'), text).some(entry => entry.id === notice.id))
})

test('같은 단어가 반복돼도 참조한 위치만 강조하며 수치와 조사는 일반 텍스트로 남는다', () => {
  const card = cardsById.get('suwume-venom-bramble')
  const copy = resolveAbilityText({ name: '', text: '도발 {taunt}{taunt}에 {cost}' }, card, text, card.id)

  assert.deepEqual(copy.textParts, [
    '도발 ', { keywordId: 'taunt', name: '도발' }, { keywordId: 'taunt', name: '도발' }, '에 ', String(card.cost),
  ])
})

test('분기 선택지와 본문이 같은 규칙을 참조하며 미등록 키와 숫자가 아닌 경로를 거부한다', () => {
  const card = structuredClone(cardsById.get('neutral-sever-link'))
  const options = card.effects[0].options.reverse()

  options.find(option => option.id === 'pressure').effects[0].amount = 7

  const copy = render(card)

  assert.match(copy.text, /7 피해/)
  assert.match(copy.effects['neutral-sever-link'].options.pressure.text, /7 피해/)
  for (const value of ['{typo}', '{effects.chooseOne.type}', '{poison']) {
    assert.throws(() => resolveAbilityText({ name: '', text: value }, card, text, card.id), /neutral-sever-link.text/)
  }
})

test('서로 다른 피해량과 소환 수량을 숫자로 표시한다', () => {
  const flame = structuredClone(cardsById.get('krapadila-heartflame'))
  const summon = structuredClone(cardsById.get('principia-automaton-assembler'))

  flame.effects[1].amount = 4
  summon.effects[0].amount = 2

  assert.match(render(flame).text, /2\/4 피해/)
  assert.match(render(summon).text, /2장을 소환/)
})
