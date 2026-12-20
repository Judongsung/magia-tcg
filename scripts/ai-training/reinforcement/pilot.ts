import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { DEFAULT_SEARCH_POLICY } from '../../../src/constants/battle/ai.ts'
import { shuffle } from '../../../src/game/battle/random.ts'
import type { BattleDecks } from '../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { simulateMatch, type MatchRecord } from '../../ai-simulation/matches/match.ts'
import { ARM, trainingPool } from '../diversity/pool.ts'
import { splitForSeed } from '../extract.ts'
import { deriveSeed } from '../policy/seeds.ts'
import { checkpoint } from '../selfplay/game.ts'
import { decisionRandom } from '../selfplay/turn.ts'
import { episodeSampler, VARIANT } from './trajectory.ts'
import { pairedTraining, VALUE_PHASE, valueSchedule } from './valueSchedule.ts'
import { OPPONENT, policySchedule, PPO_PHASE } from './policySchedule.ts'

const PHASE = 'ppo-calibration'
const PAIRS = 64
const SCHEDULE_SEED = 20261219
const SIDES = [0, 1] as const
const OWNER = 0
const INTERVAL = 8
const VALUE_FLAG = '--value'
const PAIRED_FLAG = '--paired'
const HOLDOUT_FLAG = '--holdout'
const PPO_FLAG = '--ppo'
const ROTATE_FLAG = '--rotate'
const ppo = process.argv[2] === PPO_FLAG
const value = process.argv[2] === VALUE_FLAG
const [modelFile, output, exclusions, rawTemperature = '1', repeat = '0', flag] = process.argv.slice(value || ppo ? 3 : 2)
if (!modelFile || !output || !exclusions) throw new Error('Expected policy, new output directory, calibration schedule or exclusions, temperature and optional training repeat')
const trainingRepeat = Number(repeat)
const holdout = flag === HOLDOUT_FLAG
const rotate = ppo && flag === ROTATE_FLAG
if (flag !== undefined && !rotate && (!value || (!holdout && flag !== PAIRED_FLAG))) throw new Error('Unexpected collection flag')
if (!value && trainingRepeat !== 0) throw new Error('Only value self-play can extend training data')
const temperature = Number(rawTemperature)
assert.ok(Number.isFinite(temperature) && temperature > 0)
const policy = checkpoint(modelFile)
const start = episodeSampler(policy.model, temperature)
const base = trainingPool(ARM.BASE).map(item => item.deck)
const calibration = value || ppo ? JSON.parse(readFileSync(exclusions, 'utf8')) : undefined
const catalog = await catalogHash()
if (calibration) {
  assert.equal(calibration.phase, PHASE)
  assert.equal(calibration.policy, policy.hash)
  assert.equal(calibration.catalog, catalog)
  assert.equal(calibration.temperature, temperature)
  assert.deepEqual(calibration.roster, JSON.parse(JSON.stringify(base)))
}
const excluded: number[] = calibration
  ? [...calibration.excluded, ...calibration.fixtures.map((f: { seed: number }) => f.seed)]
  : JSON.parse(readFileSync(exclusions, 'utf8'))

function calibrationSchedule() {
  const used = new Set(excluded)
  const order = base.map((_, i) => i)
  shuffle({ randomState: SCHEDULE_SEED }, order)

  return Array.from({ length: PAIRS }, (_, i) => {
    const a = order[i % order.length]
    const b = order[(i + 1 + Math.floor(i / order.length)) % order.length]
    let salt = 0
    let seed: number
    do {
      seed = deriveSeed(SCHEDULE_SEED, i, salt++)
    } while (used.has(seed) || splitForSeed(seed) !== TRAINING_SPLIT.VALIDATION)
    used.add(seed)

    return { a, b, seed }
  })
}

const paired = flag === PAIRED_FLAG ? pairedTraining(excluded, trainingRepeat) : undefined
const roster = paired?.roster ?? base
const actorGames = ppo ? policySchedule(base.length, excluded, 1, rotate) : undefined
const fixtures = actorGames ?? paired?.fixtures ?? (value ? valueSchedule(base.length, excluded, trainingRepeat, holdout) : calibrationSchedule())
const phase = ppo ? PPO_PHASE : value ? VALUE_PHASE : PHASE
const plan = { phase, policy: policy.hash, catalog, search: DEFAULT_SEARCH_POLICY,
  temperature, roster, fixtures, excluded, trainingRepeat, paired: !!paired, holdout, rotate: rotate || undefined }
mkdirSync(output)
const save = (name: string, value: unknown) => writeFileSync(join(output, name), JSON.stringify(value), { flag: 'wx' })
save('schedule.json', plan)
const bytes = readFileSync(modelFile)
assert.equal(createHash('sha256').update(bytes).digest('hex'), plan.policy)
writeFileSync(join(output, 'policy.json'), bytes, { flag: 'wx' })

const matches: MatchRecord[] = []
const digest = createHash('sha256')
for (const [index, { a, b, seed }] of fixtures.entries()) {
  const decks: BattleDecks = [roster[a], roster[b]]
  for (const startingPlayer of SIDES) {
    const matchId = index * SIDES.length + startingPlayer + 1
    const opponent = actorGames?.[index].opponent
    const learner = actorGames?.[index].owner ?? OWNER
    for (const variant of value || ppo ? [VARIANT.SAMPLE] : Object.values(VARIANT)) {
      const directOpponent = value || (ppo && opponent !== OPPONENT.BEAM)
      const trial = { phase, variant, owner: learner, weights: {}, directPolicy: true, directOpponent } as const
      const episode = start(decisionRandom(seed, startingPlayer))
      let step = 1
      const { match, actions } = simulateMatch(decks, {
        matchId, deckIds: [decks[0].id, decks[1].id], seed, startingPlayer, trial,
      }, undefined, undefined, () => { step++ }, (state, owner) => {
        if (owner !== trial.owner && opponent === OPPONENT.FROZEN) return policy.policy(state, owner)
        if (!value && opponent !== OPPONENT.SELF) assert.equal(owner, trial.owner)
        return variant === VARIANT.CONTROL ? policy.policy(state, owner) : episode.choose(state, owner, step)
      })
      if (match.error || !match.result) {
        save('failure.json', { match, actions })
        throw new Error(match.error ?? 'Incomplete pilot game ' + matchId)
      }

      const trajectory = episode.finish(match.result.winner)
      const line = JSON.stringify({ match, actions, ...trajectory }) + '\n'
      appendFileSync(join(output, 'games.jsonl'), line)
      digest.update(line)
      matches.push(match)
    }
    if (matchId % INTERVAL === 0) console.log(new Date(), matchId, '/', fixtures.length * SIDES.length)
  }
}
save('complete.json', { matches: matches.length, sha256: digest.digest('hex') })
