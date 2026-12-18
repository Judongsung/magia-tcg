import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { DEFAULT_SEARCH_POLICY, EVALUATION_WEIGHTS } from '../../../src/constants/battle/ai.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { isValidSeed } from '../../../src/game/battle/random.ts'
import type { MatchSetup } from '../../ai-simulation/matches/match.ts'
import { splitForSeed } from '../extract.ts'
import { checkpoint } from '../selfplay/game.ts'
import { POLICY_VERSION } from '../policy/features.ts'
import { deriveSeed } from '../policy/seeds.ts'

export const SOURCE = 'collection.json'
export const SUSPECTS = 'suspects.jsonl'
export const SCAN = 'scan.json'
export const VERIFIED = 'verified.jsonl'
export const CALLS = 'policy-calls.jsonl'
const OPENING_ORDERS = 2
export const ANALYZED = 0
const PHASE = 'mistake-collection'
const OPPONENT = { CURRENT: 'current', PRIOR: 'prior', BEAM: 'beam', AGGRESSIVE: 'aggressive' } as const
const VARIANTS = Object.values(OPPONENT)
const PRESSURE = { FACE_DAMAGE: EVALUATION_WEIGHTS.FACE_DAMAGE * 2, ENEMY_BOARD: EVALUATION_WEIGHTS.ENEMY_BOARD / 2 }
type Config = { current: string[]; prior: string[]; games: number; seed: number; exclude?: number[] }

export function policies(config: Config) {
  if (!Array.isArray(config.current) || !Array.isArray(config.prior)) throw new Error('Expected two checkpoint lists')
  const paths = [...config.current, ...config.prior]
  if (!config.current.length || !config.prior.length) throw new Error('Both current and previous checkpoints are required')
  const all = paths.map(path => {
    const item = checkpoint(path)
    assert.equal(item.model.featureVersion, POLICY_VERSION)

    return item
  })

  return { hashes: all.map(p => p.hash), current: all.slice(0, config.current.length), prior: all.slice(config.current.length) }
}

export async function loadSource(directory: string) {
  const source = JSON.parse(readFileSync(join(directory, SOURCE), 'utf8')) as {
    config: Config; hashes: string[]; catalog: string; part: number; parts: number
  }
  const nets = policies(source.config)
  assert.deepEqual(nets.hashes, source.hashes)
  assert.equal(await catalogHash(), source.catalog)

  return { ...source, ...nets }
}

export function fixtures(config: Config, decks: string[], part = 0, parts = 1) {
  const { seed, games } = config
  const used = new Set(config.exclude)
  if (!isValidSeed(seed) || !seed || !Number.isSafeInteger(games) || games <= 0 || games % (OPENING_ORDERS * VARIANTS.length) ||
      decks.length < 2 || new Set(decks).size !== decks.length) throw new Error('Invalid pool, seed or game count (multiple of eight required)')

  return Array.from({ length: games }, (_, i) => {
    const pair = Math.floor(i / OPENING_ORDERS)
    const round = Math.floor(pair / VARIANTS.length)
    const variant = VARIANTS[pair % VARIANTS.length]
    const left = (round + pair % VARIANTS.length) % decks.length
    const shift = Math.floor((pair % VARIANTS.length) * (decks.length - 1) / VARIANTS.length)
    const right = (left + 1 + (Math.floor(round / decks.length) + shift) % (decks.length - 1)) % decks.length
    const current = pair % config.current.length
    const other = (current + 1) % config.current.length
    const previous = round % config.prior.length
    const neural = variant === OPPONENT.CURRENT || variant === OPPONENT.PRIOR
    const trial: NonNullable<MatchSetup['trial']> = {
      variant, owner: 1, phase: PHASE, directPolicy: neural, directOpponent: true,
      weights: variant === OPPONENT.AGGRESSIVE ? PRESSURE : {}, search: DEFAULT_SEARCH_POLICY,
    }
    let salt = 0
    let next: number
    do {
      next = deriveSeed(seed, i, salt++)
    } while (!next || used.has(next) || splitForSeed(next) !== TRAINING_SPLIT.TRAIN)
    used.add(next)
    const setup: MatchSetup = {
      matchId: i + 1, seed: next, startingPlayer: i % OPENING_ORDERS ? 1 : 0, deckIds: [decks[left], decks[right]], trial,
    }

    return { setup, current, other, previous, prior: variant === OPPONENT.PRIOR }
  }).filter((_, i) => Math.floor(i / OPENING_ORDERS) % parts === part)
}
