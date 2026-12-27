import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BEAM_SETTINGS, DEFAULT_SEARCH_POLICY, EVALUATION_WEIGHTS, type EvaluationWeights } from '../../../../src/constants/battle/ai.ts'
import { DECK_DIFFICULTY } from '../../../../src/constants/decks.ts'
import { chooseDefaultAction, decisionBudget } from '../../../../src/game/ai/gameplay.ts'
import { NONZERO_SEED, shuffle } from '../../../../src/game/battle/random.ts'
import { policyScorer } from '../../policy/strategy.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { frozenFeatures } from '../preference/features.ts'
import { preferencePolicy } from '../preference/policy.ts'

type PlayerConfig = { id: string; weight: number } & (
  { policy: string; head?: string } | { beam: Partial<EvaluationWeights> }
)
export type Config = { teacher: string; temperature: number; players: PlayerConfig[] }
export type Seats = [string, string]
const MAX_PLAYERS = 32

export function readPool(path: string): Config {
  const pool = JSON.parse(readFileSync(path, 'utf8'))
  assert.ok(Number.isFinite(pool.temperature) && pool.temperature > 0)
  assert.ok(Array.isArray(pool.players) && pool.players.length && pool.players.length <= MAX_PLAYERS)
  const ids = new Set<string>()
  let total = 0
  for (const p of pool.players) {
    assert.ok(typeof p.id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(p.id) && !ids.has(p.id), 'Invalid or repeated player')
    ids.add(p.id)
    assert.ok(Number.isSafeInteger(p.weight) && p.weight > 0)
    total += p.weight
    assert.ok(Object.keys(p).every(k => ['id', 'weight', 'policy', 'head', 'beam'].includes(k)))
    if ('beam' in p) {
      assert.ok(!('policy' in p || 'head' in p) && p.beam && typeof p.beam === 'object' && !Array.isArray(p.beam))
      for (const [k, v] of Object.entries(p.beam)) {
        assert.ok(Object.hasOwn(EVALUATION_WEIGHTS, k) && typeof v === 'number' && Number.isFinite(v) && v > 0,
          'Invalid beam multiplier: ' + k)
      }
    } else {
      assert.ok(typeof p.policy === 'string' && p.policy && (!('head' in p) || (typeof p.head === 'string' && p.head)))
    }
  }
  // The repeat sampler draws from the products of the two seat weights.
  assert.ok(Number.isSafeInteger(total * total) && total * total <= 2 ** 32, 'Policy weights exceed the RNG range')
  assert.ok(pool.players.some((p: PlayerConfig) => p.id === pool.teacher && 'policy' in p && !p.head),
    'The fixed teacher must have a base policy without a correction head')

  return pool
}

function load(p: PlayerConfig) {
  const { id, weight } = p
  if ('beam' in p) {
    const weights = { ...EVALUATION_WEIGHTS } as EvaluationWeights
    for (const k of Object.keys(p.beam) as (keyof EvaluationWeights)[]) {
      weights[k] *= p.beam[k]!
      assert.ok(Number.isFinite(weights[k]))
    }
    const budget = () => decisionBudget(DECK_DIFFICULTY.HELLFIRE)
    const identity = { id, weight, weights, search: DEFAULT_SEARCH_POLICY, previews: budget().limit, settings: BEAM_SETTINGS }

    return { identity, choose: (state: Parameters<typeof chooseDefaultAction>[0], owner: 0 | 1) =>
      chooseDefaultAction(state, owner, weights, budget()) }
  }
  const actor = checkpoint(p.policy)
  assert.ok(actor.model.context?.entities?.observation?.columns.length, 'Missing observation schema for ' + id)
  const corrected = p.head ? preferencePolicy(actor, p.head) : undefined
  const identity = { id, weight, policy: actor.hash, head: corrected?.hash ?? null }

  return { identity, choose: actor.policy, score: corrected?.score ?? policyScorer(actor.model), model: actor.model }
}

export type Player = ReturnType<typeof load>
export function loadPool(config: Config) {
  const entries = config.players.map(load)
  const byId = new Map(entries.map(p => [p.identity.id, p]))
  const teacher = byId.get(config.teacher)!
  const width = teacher.model?.context?.entities?.observation?.columns.length
  assert.ok(teacher.model && teacher.identity.policy && width)

  return { entries: entries.map(p => p.identity), get: (id: string) => byId.get(id)!,
    teacher: { ...frozenFeatures(teacher.model), width }, policy: teacher.identity.policy, temperature: config.temperature }
}
export type Pool = ReturnType<typeof loadPool>

// Each deck keeps its policy for both starts. Allocate exact integer quotas across deck seats.
export function seatPlan(players: Config['players'], pairs: number, seed: number): Seats[] {
  const n = pairs * 2
  const total = players.reduce((s, x) => s + x.weight, 0)
  assert.ok(Number.isSafeInteger(total * n))
  const counts = players.map(({ id, weight }) => ({ id, count: Math.floor(n * weight / total), remainder: n * weight % total }))
  const left = n - counts.reduce((s, x) => s + x.count, 0)
  counts.sort((a, b) => b.remainder - a.remainder)
  for (let i = 0; i < left; i++) counts[i].count++
  const slots = counts.flatMap(p => Array<string>(p.count).fill(p.id))
  shuffle({ randomState: seed || NONZERO_SEED }, slots)

  return Array.from({ length: pairs }, (_, i) => [slots[2 * i], slots[2 * i + 1]])
}
