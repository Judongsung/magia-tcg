import assert from 'node:assert/strict'
import test from 'node:test'
import { PATTERN, PATTERN_METHOD, neighbours, nextStep, searchPattern } from '../../scripts/ai-simulation/pattern/search.ts'
import { patternOptions } from '../../scripts/ai-simulation/pattern/run.ts'
import { BEAM_SETTINGS, SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { BEAM_POLICIES } from '../../src/game/ai/strategies/beam/policies.ts'
import { chooseDefaultAction } from '../../src/game/ai/gameplay.ts'
import { ACTION_STRATEGIES } from '../../src/game/ai/strategies/index.ts'
import { decks } from '../../src/catalog/decks/index.ts'
import { simulateMatch, replayMatch } from '../../scripts/ai-simulation/matches/match.ts'

const evidence = (better, worse, changed = 10) => ({ better, worse, delta: better - worse, changed, games: 20 })

test('단독 조정이 중립인 두 가중치는 상호작용이 있는 방향에서만 함께 이동한다', () => {
  const initial = { FACE_DAMAGE: 1, ENEMY_BOARD: 2 }
  const keys = Object.keys(initial)
  const compare = (_center, row) => row.FACE_DAMAGE === 2 && row.ENEMY_BOARD === 1 ? evidence(3, 0) : evidence(0, 0)
  const old = searchPattern(initial, keys, 1, compare, PATTERN_METHOD.COORDINATE)
  const joint = searchPattern(initial, keys, 1, compare, PATTERN_METHOD.PAIRWISE)

  assert.deepEqual(old.selected, initial)
  assert.equal(old.history[0].candidates.length, 4)
  assert.equal(joint.history[0].candidates.length, 8)
  assert.deepEqual(joint.selected, { FACE_DAMAGE: 2, ENEMY_BOARD: 1 })
  assert.equal(new Set(joint.history[0].candidates.map(row => JSON.stringify(row.weights))).size, 8)
})

test('세 축 이상에서도 단독 승점이 높은 두 축만 조합하고 조합이 악화되면 단독 후보를 채택한다', () => {
  const initial = { SHIELD: 1, MINION: 1, TAUNT: 1, DISCOUNT: 1 }
  const result = searchPattern(initial, Object.keys(initial), 1, (_center, row) => {
    if (Object.values(row).filter(value => value !== 1).length > 1) return evidence(0, 5)
    if (row.DISCOUNT === 2) return evidence(4, 0)
    if (row.MINION === 0.5) return evidence(3, 0)

    return evidence(0, 0)
  }, PATTERN_METHOD.PAIRWISE)
  const probes = result.history[0].candidates

  assert.equal(probes.length, 12)
  assert.ok(probes.slice(8).every(probe => probe.keys.join(',') === 'DISCOUNT,MINION'))
  assert.deepEqual(result.selected, { ...initial, DISCOUNT: 2 })
})

test('패턴 탐색은 한 축씩 반·두 배로 평가하고, 개선 방향으로 이동한 뒤 폭을 줄여 미세 조정한다', () => {
  const center = { FACE_DAMAGE: 1, ENEMY_BOARD: 2 }
  const grid = neighbours(center, Object.keys(center), 1)

  assert.deepEqual(grid.map(row => row.weights), [
    { FACE_DAMAGE: 0.5, ENEMY_BOARD: 2 }, { FACE_DAMAGE: 2, ENEMY_BOARD: 2 },
    { FACE_DAMAGE: 1, ENEMY_BOARD: 1 }, { FACE_DAMAGE: 1, ENEMY_BOARD: 4 },
  ])

  const score = row => -Math.abs(Math.log2(row.FACE_DAMAGE) - 0.65)
  const result = searchPattern(center, ['FACE_DAMAGE'], 3, (current, candidate) => {
    const gain = score(candidate) - score(current)

    return gain > 0 ? evidence(4, 0) : evidence(0, 4)
  })

  assert.deepEqual(result.history.map(row => row.decision), [PATTERN.MOVE, PATTERN.CONTRACT, PATTERN.MOVE])
  assert.ok(Math.abs(result.selected.FACE_DAMAGE - Math.SQRT2) < 1e-12)
  assert.equal(result.selected.ENEMY_BOARD, 2)
  assert.deepEqual(center, { FACE_DAMAGE: 1, ENEMY_BOARD: 2 })
})

test('행동이 같으면 한 번만 넓히고, 시드 결과가 엇갈리면 탐색 폭을 유지하고 추가 시드를 사용한다', () => {
  const flat = [evidence(0, 0, 0)]
  const mixed = [evidence(3, 2)]

  assert.equal(nextStep(flat, false, false).decision, PATTERN.EXPAND)
  assert.equal(nextStep(flat, true, false).decision, PATTERN.FLAT)
  assert.equal(nextStep(mixed, false, false).decision, PATTERN.MORE_SEEDS)
  assert.equal(nextStep(mixed, false, true).decision, PATTERN.CONTRACT)
  assert.equal(nextStep([evidence(4, 2)], false, true).decision, PATTERN.MOVE)
  assert.equal(nextStep([evidence(8, 6)], false, true).decision, PATTERN.CONTRACT)

  const runs = searchPattern({ FACE_DAMAGE: 1 }, ['FACE_DAMAGE'], 2, (_center, _candidate, extra) =>
    extra ? evidence(3, 3) : mixed[0])
  assert.deepEqual(runs.history.map(row => [row.round, row.step, row.extraSeeds]), [[1, 1, false], [1, 1, true], [2, 0.5, true]])
  assert.equal(runs.selected.FACE_DAMAGE, 1)
})

test('실험 설정은 전략을 고정하고 추가 학습 시드와 최종 검증 시드를 격리한다', () => {
  const config = patternOptions({ strategy: SEARCH_POLICY.COMBINED, seeds: [0, 0x80000000] })

  assert.equal(new Set([...config.seeds, config.extra, ...config.holdout]).size, 5)
  assert.equal(config.opponentStrategy, SEARCH_POLICY.COMBINED)
  assert.equal(config.method, PATTERN_METHOD.COORDINATE)
  assert.throws(() => patternOptions({ method: 'missing' }))
  assert.throws(() => patternOptions({ compareMethods: 'yes' }))
  const fixed = patternOptions({ opponentStrategy: SEARCH_POLICY.BEAM, seeds: [1, 2], fixedCandidate: { FACE_DAMAGE: 0.35 } })

  assert.deepEqual(fixed.seeds, fixed.holdout)
  assert.deepEqual(fixed.weights, ['FACE_DAMAGE'])
  assert.equal(fixed.opponentStrategy, SEARCH_POLICY.BEAM)
  assert.throws(() => patternOptions({ fixedCandidate: { FACE_DAMAGE: 0.35 } }), /seeds/)
  assert.throws(() => patternOptions({ fixedCandidate: { invalid: 1 }, seeds: [1, 2] }), /weight/)
  assert.throws(() => patternOptions({ fixedCandidate: { FACE_DAMAGE: 0.35 }, seeds: [1, 2], rounds: 1 }), /rounds/)
  assert.throws(() => patternOptions({ opponentStrategy: 'missing' }))
  assert.throws(() => patternOptions({ weights: ['MAX_PREVIEWS'] }))
  assert.throws(() => patternOptions({ seeds: [1, 1] }))
  assert.throws(() => patternOptions({ rounds: -1 }))
  assert.throws(() => patternOptions({ strategy: 'missing' }))
  assert.throws(() => patternOptions({ weight: 'SHIELD' }))
})

test('결합 빔은 독립 정책에서 같은 후속 선택 및 후보 추출 함수를 참조한다', () => {
  assert.deepEqual(Object.keys(ACTION_STRATEGIES).sort(), Object.values(SEARCH_POLICY).sort())
  assert.equal(BEAM_POLICIES[SEARCH_POLICY.COMBINED].followups, BEAM_POLICIES[SEARCH_POLICY.FOLLOWUPS].followups)
  assert.equal(BEAM_POLICIES[SEARCH_POLICY.COMBINED].sampler, BEAM_POLICIES[SEARCH_POLICY.SAMPLING].sampler)
})

test('실전·기본 대전·패턴 탐색은 도발 제거 처치 검사를 포함한 너비 6·깊이 3 결합 빔을 사용한다', () => {
  const config = patternOptions()
  const deckIds = ['deck-empire', 'hellfire-joshua']
  const pair = deckIds.map(id => decks.find(deck => deck.id === id))
  const { match, actions } = simulateMatch(pair, { matchId: 1, deckIds, startingPlayer: 1, seed: 313 })
  const trial = { phase: 'test', owner: 0, variant: 'baseline', weights: {},
    search: SEARCH_POLICY.TAUNT_FINISH, opponentSearch: SEARCH_POLICY.TAUNT_FINISH }

  assert.equal(chooseDefaultAction, ACTION_STRATEGIES[SEARCH_POLICY.TAUNT_FINISH])
  assert.equal(config.strategy, SEARCH_POLICY.TAUNT_FINISH)
  assert.equal(config.opponentStrategy, SEARCH_POLICY.TAUNT_FINISH)
  assert.equal(BEAM_SETTINGS.WIDTH, 6)
  assert.equal(BEAM_SETTINGS.DEPTH, 3)
  assert.ok(match.result)
  assert.deepEqual(replayMatch(pair, { ...match, trial }, actions, true), match.result)
})

test('결합 전략과 실험 가중치를 함께 기록해도 동일한 판단과 결과로 재대전한다', () => {
  const deckIds = ['deck-empire', 'hellfire-joshua']
  const pair = deckIds.map(id => decks.find(deck => deck.id === id))
  const trial = { phase: 'test', owner: 0, variant: 'combined', weights: { FACE_DAMAGE: 1.4 },
    search: SEARCH_POLICY.COMBINED, previewLimit: 24 }
  const result = simulateMatch(pair, { matchId: 1, deckIds, startingPlayer: 1, seed: 313, trial })
  const saved = JSON.parse(JSON.stringify(result))

  assert.equal(result.match.error, undefined)
  assert.ok(result.match.result)
  assert.deepEqual(replayMatch(pair, saved.match, saved.actions, true), result.match.result)
})

test('동일 정책·예산·기본 가중치에서 실험 측을 뒤집어도 양측의 수순이 일치한다', () => {
  const deckIds = ['deck-empire', 'hellfire-joshua']
  const pair = deckIds.map(id => decks.find(deck => deck.id === id))
  const setup = { matchId: 1, deckIds, startingPlayer: 1, seed: 313 }
  const trial = { phase: 'symmetric', variant: 'baseline', weights: {}, search: SEARCH_POLICY.COMBINED,
    opponentSearch: SEARCH_POLICY.COMBINED, previewLimit: 24 }
  const left = simulateMatch(pair, { ...setup, trial: { ...trial, owner: 0 } })
  const right = simulateMatch(pair, { ...setup, trial: { ...trial, owner: 1 } })

  assert.ok(left.match.result)
  assert.deepEqual(left.actions, right.actions)
  assert.equal(left.match.stateHash, right.match.stateHash)
  assert.deepEqual(replayMatch(pair, left.match, left.actions, true), left.match.result)
})
