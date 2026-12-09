import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateDeck } from '../../src/game/ai/deckEstimate.ts'
import { observeDeck } from '../../src/game/ai/deckObservation.ts'

const tome = 'principia-infi-forbidden-tome'
const yokai = 'principia-unleashed-yokai'
const project = 'principia-city-labyrinth'
const faction = 'principia'
const hero = 'hero-joshua'

function preset(id, cards, heroId = hero) {
  return { id, faction, heroId, cards: cards.map(([cardId, count]) => ({ cardId, count })) }
}

test('정체불명이 공개될 때까지 비용만 관측하고 생성·드로우·재사용은 단서를 중복시키지 않는다', () => {
  const token = { instanceId: 4, get cardId() { throw new Error('Private card read') } }
  const hidden = { kind: 'play', owner: 1, concealedCost: 6, get cardId() { throw new Error('Concealed identity read') } }
  const play = { type: 'summon', instanceId: 4, slot: 2 }
  const tracker = observeDeck({ hand: [token], deck: [] }, 1)

  assert.equal(tracker.record(1, play, [{ kind: 'draw', owner: 1, targets: [{ id: tome }] }]), false)
  assert.equal(tracker.record(1, { ...play, instanceId: 5 }, [hidden]), false)
  assert.equal(tracker.record(1, play, [hidden]), true)
  assert.deepEqual(tracker.clues(), [{ concealedCost: 6 }])
  assert.equal(tracker.record(0, { type: 'attack' }, [{ kind: 'reveal', owner: 1, cardId: tome, instanceId: 4 }]), true)
  assert.deepEqual(tracker.clues(), [{ cardId: tome }])
  assert.equal(tracker.record(1, play, [hidden]), false)
  assert.deepEqual(tracker.clues(), [{ cardId: tome }])
})

const catalog = [
  preset('a', [[tome, 1], [project, 2], ['other', 1]]),
  preset('b', [[yokai, 1], [project, 1], ['other', 2]]),
  preset('c', [['other', 4]], 'another-hero'),
]
const estimate = clues => estimateDeck(hero, faction, clues, catalog)

test('숨은 패·덱과 사용한 비공개 카드의 정체를 바꿔도 공개 비용이 같으면 추정이 같다', () => {
  function report(handId, deckId) {
    const tracker = observeDeck({ hand: [{ instanceId: 1, cardId: handId }], deck: [{ instanceId: 2, cardId: deckId }] }, 0)

    tracker.record(0, { type: 'summon', instanceId: 1, slot: 0 }, [
      { kind: 'play', owner: 0, cardId: handId, concealedCost: 6 },
      { kind: 'summon', owner: 0, cardId: handId, concealedCost: 6 },
    ])

    return estimate(tracker.clues())
  }

  assert.deepEqual(report(tome, project), report(yokai, 'unseen-card'))
})

test('비용이 같은 가려진 카드들은 같은 단서이고 공개되거나 채용 매수를 넘으면 후보가 좁혀진다', () => {
  const hidden = estimate([{ concealedCost: 6 }])
  const known = estimate([{ cardId: tome }])

  assert.equal(hidden.candidates.length, 2)
  assert.equal(hidden.candidates[0].weight, hidden.candidates[1].weight)
  assert.deepEqual(known.candidates.map(entry => entry.deckId), ['a'])
  assert.ok(known.candidates[0].weight > hidden.candidates[0].weight)
  assert.equal(estimate([{ cardId: tome }, { concealedCost: 6 }]).other, 1)
  assert.equal(estimate([{ cardId: project }, { cardId: project }]).candidates.length, 1)
  assert.ok(estimate([{ cardId: project }]).candidates[0].deckId === 'a')
  assert.equal(estimate([{ cardId: 'new-workshop-card' }]).other, 1)
  assert.equal(estimateDeck('workshop-hero', faction, [], catalog).other, 1)
})
