import assert from 'node:assert/strict'
import test from 'node:test'
import { simulateMatch, replayMatch } from '../../scripts/ai-simulation/matches/match.ts'
import { pairedResults, parseVariants, validationSeeds } from '../../scripts/ai-simulation/compare.ts'
import { NONZERO_SEED } from '../../src/game/battle/random.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { officialCardsById } from '../../src/catalog/cards/index.ts'
import { createBattle } from '../../src/game/battle/setup/setup.ts'
import { pairedGames } from '../../scripts/ai-simulation/matches/fixtures.ts'
import { simulateSeries } from '../../scripts/ai-simulation/matches/series.ts'

const pair = ['hellfire-hanna', 'hellfire-joshua'].map(id => decks.find(deck => deck.id === id))
const setup = { matchId: 1, deckIds: pair.map(deck => deck.id), seed: 44, startingPlayer: 1 }

test('학습 대전의 작업자 수는 양의 정수만 허용한다', async () => {
  const [target, enemy] = pair
  const schedule = { target: target.id, opponents: [enemy.id], seeds: [44], first: 'both' }

  for (const workers of [0, -1, 1.5]) {
    await assert.rejects(simulateSeries(target, [enemy], schedule, { workers }).next(), /Invalid worker count/)
  }
})

test('병렬 대전은 중지 시 배정된 경기만 순서대로 마치고 단일 스레드의 수순을 재현한다', async () => {
  const target = { ...decks.find(deck => deck.id === 'deck-empire'), difficulty: 'easy' }
  const enemy = { ...decks.find(deck => deck.id === 'deck-tower'), difficulty: 'easy' }
  const schedule = { target: target.id, opponents: [enemy.id], seeds: [44, 71, 99], first: 'both' }
  const stop = new AbortController()
  let completed = 0

  for await (const { match, actions, targetSlot } of simulateSeries(target, [enemy], schedule, { signal: stop.signal, workers: 2 })) {
    stop.abort()
    assert.equal(match.matchId, ++completed)
    assert.equal(match.seed, schedule.seeds[Math.floor((completed - 1) / 2)])
    assert.equal(match.startingPlayer, completed % 2 ? targetSlot : 1 - targetSlot)
    assert.ok(match.result)
    const ordered = targetSlot === 0 ? [target, enemy] : [enemy, target]

    assert.deepEqual(replayMatch(ordered, match, actions, true), match.result)
  }

  assert.ok(completed > 0 && completed <= 2)
})

test('제작 카드가 포함된 병렬 대전은 같은 카탈로그를 전달해 재생할 수 있다', async () => {
  const base = decks.find(deck => deck.id === 'deck-empire')
  const [first, ...rest] = base.cards
  const card = { ...officialCardsById.get(first.cardId), id: 'test-simulation-card' }
  const target = { ...base, difficulty: 'easy', cards: [{ ...first, cardId: card.id }, ...rest] }
  const enemy = { ...decks.find(deck => deck.id === 'deck-tower'), difficulty: 'easy' }
  const schedule = { target: target.id, opponents: [enemy.id], seeds: [44], first: 'target' }
  let completed = 0

  for await (const { match, actions, targetSlot } of simulateSeries(target, [enemy], schedule, { catalog: { cards: [card] } })) {
    const ordered = targetSlot === 0 ? [target, enemy] : [enemy, target]

    assert.equal(match.error, undefined)
    assert.ok(match.result)
    assert.equal(Object.hasOwn(match, 'customCards'), false)
    assert.deepEqual(replayMatch(ordered, match, actions, true, undefined, [card]), match.result)
    completed++
  }

  assert.equal(completed, 1)
})

test('비교 대전은 같은 시드와 상대마다 대상 좌석과 선후공을 독립적으로 교차한다', () => {
  const [target, enemy] = pair
  const games = [...pairedGames(target, [enemy], [44, 71])]

  assert.equal(games.length, 8)
  for (const seed of [44, 71]) {
    const seats = games.filter(game => game.seed === seed)

    assert.deepEqual(seats.map(game => [game.owner, game.startingPlayer]), [[0, 0], [0, 1], [1, 0], [1, 1]])
    assert.ok(seats.every(game => game.pair[game.owner] === target && game.pair[1 - game.owner] === enemy))
  }
})

test('NPC끼리의 대전 기록을 JSON에서 복원하고 같은 AI 판단을 재현한다', () => {
  const { match, actions } = simulateMatch(pair, setup)
  const saved = JSON.parse(JSON.stringify(actions))

  assert.throws(() => createBattle(pair), /Opponent-only hero/)
  assert.equal(match.error, undefined)
  assert.ok(match.result)
  assert.deepEqual(replayMatch(pair, match, saved, true), match.result)
  assert.throws(() => replayMatch(pair, match, saved.slice(1)), /Incomplete action log/)
})

test('행동 상한에 도달하면 마지막 정상 행동까지 재생 가능하며 무승부로 집계하지 않는다', () => {
  const { match, actions } = simulateMatch(pair, setup, 3)

  assert.match(match.error, /Action limit/)
  assert.equal(match.result, null)
  assert.equal(match.actionCount, 3)
  assert.equal(replayMatch(pair, match, actions), null)
})

test('쌍별 비교는 무승부에 반 점을 주고 어느 한쪽이라도 실패한 경기는 양쪽 승점에서 제외한다', () => {
  assert.deepEqual(pairedResults([1, 0, 0.5, null, 0, 0], [0.5, 1, 0.5, 1, null, 0]), {
    better: 1, worse: 1, equal: 2, failed: 2, delta: 0.5, baselinePoints: 1.5, candidatePoints: 2,
  })
  const selection = [0, 0x80000000, 44]
  const holdout = validationSeeds(selection)

  assert.deepEqual(validationSeeds(selection), holdout)
  assert.equal(new Set([...selection, ...holdout]).size, 6)
  assert.ok(!holdout.includes(NONZERO_SEED))
  assert.throws(() => validationSeeds([0, NONZERO_SEED]))
})

test('후보 파일은 전장 평가 가중치만 허용하고 실전 기본 설정을 덮어쓰지 않는다', () => {
  const candidate = { name: 'survival', weights: { MINION: 0, FACE_DAMAGE: 0.25 } }

  assert.deepEqual(parseVariants([candidate]), [candidate])
  assert.throws(() => parseVariants([candidate, candidate]))
  assert.throws(() => parseVariants([{ name: 'illegal', weights: { MAX_PREVIEWS: 512 } }]))
  assert.throws(() => parseVariants([{ name: 'broken', weights: { SHIELD: NaN } }]))
})

test('가중치 실험은 대상 슬롯의 판단만 바꾸고, 실험 로그 재대전에서도 해당 가중치를 복원한다', () => {
  const trial = { owner: 1, phase: 'selection', variant: 'save-mana', weights: { MANA_VALUE: 100 } }
  const original = simulateMatch(pair, setup)
  const modified = simulateMatch(pair, { ...setup, trial })
  const firstDifference = modified.actions.findIndex((entry, index) =>
    JSON.stringify(entry.action) !== JSON.stringify(original.actions[index]?.action))

  assert.equal(modified.match.error, undefined)
  assert.ok(firstDifference >= 0)
  assert.equal(modified.actions[firstDifference].owner, trial.owner)
  assert.deepEqual(replayMatch(pair, modified.match, modified.actions, true), modified.match.result)
  assert.equal(simulateMatch(pair, setup).match.stateHash, original.match.stateHash)
})

test('전략 재대전은 저장된 탐색 방식과 예산을 복원하고 대상 슬롯의 판단 시간만 집계한다', () => {
  const trial = { owner: 1, phase: 'validation', variant: 'beam', search: 'beam', previewLimit: 16, weights: {} }
  const samples = []
  const { match, actions } = simulateMatch(pair, { ...setup, trial }, undefined, (ms, count) => samples.push({ ms, count }))

  assert.equal(match.error, undefined)
  assert.ok(match.result)
  assert.equal(samples.length, actions.filter(action => action.owner === trial.owner).length)
  assert.ok(samples.every(sample => sample.ms >= 0 && sample.count <= trial.previewLimit))
  assert.deepEqual(replayMatch(pair, JSON.parse(JSON.stringify(match)), actions, true), match.result)
})

test('프리셋 난이도는 결정마다 새 예산을 적용하고 고정 예산 실험은 그 값을 우선한다', () => {
  const easy = pair.map(deck => ({ ...deck, difficulty: 'easy' }))
  const trial = { owner: 1, phase: 'validation', variant: 'difficulty', search: 'beam-taunt-finish',
    opponentSearch: 'beam-taunt-finish', weights: {} }
  const costs = []
  const capped = simulateMatch(easy, { ...setup, trial }, undefined, (_ms, used) => costs.push(used))
  const reference = simulateMatch(easy, { ...setup, trial: { ...trial, previewLimit: 32 } })

  assert.ok(capped.match.result)
  assert.equal(capped.match.stateHash, reference.match.stateHash)
  assert.ok(Math.max(...costs) > 0 && Math.max(...costs) <= 32)
  assert.deepEqual(capped.actions, simulateMatch(easy, setup).actions)
})
