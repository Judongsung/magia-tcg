import assert from 'node:assert/strict'
import test from 'node:test'
import { scenario } from '../helpers/scenario.mjs'
import { applyBattleAction } from '../../src/game/battle/index.ts'
import { groupIndices, policyActions } from '../../scripts/ai-training/policy/actions.ts'
import { encodeCandidates, POLICY_COLUMNS, POLICY_VERSION, STATIC_VERSION } from '../../scripts/ai-training/policy/features.ts'
import { compileDecision, compilePolicy } from '../../scripts/ai-training/policy/strategy.ts'
import { pool, POOL } from '../../scripts/ai-training/policy/pool.ts'
import { LEAGUE, leagueOptions, pairingSeeds } from '../../scripts/ai-training/policy/league.ts'

test('정책 비교는 기존 기본값을 유지하고 대진마다 겹치지 않는 시드를 배정한다', () => {
  const model = 'test=package.json'
  const defaults = leagueOptions([model])
  assert.equal(defaults.firstSeed, LEAGUE.FIRST_SEED)
  assert.equal(defaults.seedsPerPair, 1)
  const settings = leagueOptions(['--first-seed', '45001', '--seeds-per-pair', '3', model])
  assert.deepEqual(settings.models, defaults.models)
  const seeds = Array.from({ length: 60 }, (_, i) => pairingSeeds(settings.firstSeed, settings.seedsPerPair, i)).flat()
  assert.equal(seeds[0], 45001)
  assert.equal(new Set(seeds).size, 180)
  assert.throws(() => leagueOptions(['--seeds-per-pair', '0', model]), /Invalid seeds/)
  assert.throws(() => leagueOptions(['--first-seed', '0', model]), /Invalid first/)
  assert.throws(() => pairingSeeds(2 ** 32 - 1, 3, 1), /seed range/)
})

function fields(state, candidate, version = POLICY_VERSION) {
  const row = encodeCandidates(state, 0, [candidate], version)
  return Object.fromEntries(POLICY_COLUMNS.map((key, i) => [key, row[i]]))
}

test('패 수를 참조하는 출전 피해를 식별하고 원본과 비공개 정보를 보존한다', () => {
  const state = scenario('krapadila-scale-priest')
  state.players[1].health = 3
  for (let i = 0; i < 4; i++) {
    state.players[0].hand.push({ cardId: 'krapadila-undying-ember', instanceId: state.nextInstanceId++ })
  }
  const original = structuredClone(state)
  const play = policyActions(state, 0).candidates.find(c => c.action.type === 'summon' && c.action.choices['effects/1'] === 'hero')
  assert.equal(fields(state, play, STATIC_VERSION).heroDamage, 0)
  const f = fields(state, play)
  assert.equal(f.heroDamage, 4)
  assert.equal(f.heroKill, 1)
  assert.deepEqual(state, original)
  assert.equal(applyBattleAction(state, 0, play.action).result.winner, 0)
})

test('선택한 손패 카드 수에 비례하는 주문은 실제로 선택한 카드의 수를 반영한다', () => {
  const state = scenario('krapadila-open-brazier')
  state.players[0].hand.push({ cardId: 'krapadila-undying-ember', instanceId: state.nextInstanceId++ })
  const casts = policyActions(state, 0).candidates.filter(c => c.action.type === 'cast' && Object.values(c.action.choices).includes('hero'))
  assert.equal(casts.length, 2)
  for (const c of casts) {
    const next = applyBattleAction(state, 0, c.action)
    assert.equal(fields(state, c).heroDamage, state.players[1].health - next.players[1].health)
  }
})

test('출처별 요약은 배치 수를 분리하고 순서를 바꿔도 같은 값을 유지한다', () => {
  const rows = [[1, 4], [3, 4], [5, 2]].map(row => Float32Array.from(row))
  const groups = groupIndices([1, 1, 2].map(instanceId => ({ action: { type: 'summon', instanceId } })))
  assert.deepEqual([...pool(rows, groups, POOL.SOURCE_MEAN)], [3.5, 3])
  assert.deepEqual([...pool(rows, groups, POOL.SOURCE_MAX)], [4, 3, 5, 4])
  assert.deepEqual(pool(rows.toReversed(), groups.toReversed(), POOL.SOURCE_MAX), pool(rows, groups, POOL.SOURCE_MAX))
})

test('전체 후보 문맥이 순위를 바꾸며 다른 결정의 입력을 섞지 않는다', () => {
  const n = POLICY_COLUMNS.length
  const model = {
    columns: POLICY_COLUMNS, featureVersion: POLICY_VERSION, modelVersion: 1, clip: 8,
    mean: Array(n).fill(0), inverseStd: Array(n).fill(1),
    context: { method: POOL.MEAN, weights: [1, 0] },
    layers: [
      { inputs: n, outputs: 1, weights: POLICY_COLUMNS.map((_, i) => Number(i === 0)), bias: [0], activation: 'relu' },
      { inputs: 1, outputs: 2, weights: [1, 1], bias: [-5, 0], activation: 'relu' },
      { inputs: 2, outputs: 1, weights: [3, -1], bias: [0], activation: 'linear' },
    ],
  }
  const score = compileDecision(model)
  const decide = values => {
    const rows = new Int8Array(n * values.length)
    values.forEach((v, i) => { rows[i * n] = v })

    return score(rows, values.map((_, i) => i))
  }
  const a = decide([1, 3, 0])
  const b = decide([1, 3, 8])
  assert.ok(a[0] > a[1] && b[0] < b[1])
  assert.deepEqual(a, decide([0, 3, 1]).reverse())
  assert.throws(() => compilePolicy(model), /all candidates/)
  assert.throws(() => compileDecision({ ...model, context: { ...model.context, weights: [0] } }), /vector/)
})
