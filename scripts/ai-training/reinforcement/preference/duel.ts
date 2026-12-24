import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { PLAYER_INDICES } from '../../../../src/constants/battle/rules.ts'
import type { BattleDecks, DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { matchSteps, replayMatch } from '../../../ai-simulation/matches/match.ts'
import type { CoveragePlan } from '../../diversity/coverage.ts'
import { composition } from '../../diversity/pool.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { decisionRandom, reward } from '../../selfplay/turn.ts'
import { runLanes } from '../batchedGames.ts'
import { directml, MODEL } from '../inference.ts'
import { hash } from '../planGeneration.ts'
import { episodeSampler } from '../trajectory.ts'
import { preferencePolicy } from './policy.ts'

const PHASE = 'preference-validation'
const VARIANT = 'corrected'
const BLOCK = 48
const PER_FIXTURE = PLAYER_INDICES.length ** 2
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  directml: { type: 'string' }, fixtures: { type: 'string' },
} })
const [folder, model, validation, output] = positionals
if (!values.directml || positionals.length !== 4) {
  throw new Error('Expected frozen collection, trained head folder, validation schedule, output and --directml <python>')
}
const input = readFileSync(validation)
const plan: CoveragePlan & { catalog: string } = JSON.parse(input.toString())
const count = Number(values.fixtures ?? plan.schedule.length)
assert.ok(Number.isSafeInteger(count) && count > 0 && count <= plan.schedule.length)
const schedule = readFileSync(join(folder, 'schedule.json'))
const source = JSON.parse(schedule.toString())
const actor = checkpoint(join(folder, 'policy.json'))
const path = join(model, 'head.json')
const report = JSON.parse(readFileSync(join(model, 'report.json'), 'utf8'))
const policy = preferencePolicy(actor, path)
assert.equal(policy.hash, report.model)
assert.equal(report.schedule, hash(schedule))
assert.equal(actor.hash, source.policy)
assert.equal(plan.catalog, source.catalog)
assert.equal(plan.catalog, await catalogHash())
const used = new Set(source.fixtures.map((f: { seed: number }) => f.seed))
const seen = new Set(source.roster.map((deck: DeckDefinition) => composition(deck)))
const pool = new Map(plan.pool.map(({ deck }) => [deck.id, deck]))
const tasks = plan.schedule.slice(0, count).flatMap(({ seed, split, deckIds, tier }, i) => {
  assert.ok(split === TRAINING_SPLIT.VALIDATION && !used.has(seed))
  used.add(seed)
  const [left, right] = deckIds.map(id => pool.get(id))
  assert.ok(left && right && !seen.has(composition(left)) && !seen.has(composition(right)))
  const decks: BattleDecks = [left, right]

  return PLAYER_INDICES.flatMap(owner => PLAYER_INDICES.map(startingPlayer => {
    const trial = { phase: PHASE, variant: VARIANT, owner, weights: {}, directPolicy: true, directOpponent: true }
    const matchId = i * PER_FIXTURE + owner * PLAYER_INDICES.length + startingPlayer + 1

    return { i, decks, tier, setup: { matchId, trial, seed, deckIds, startingPlayer } }
  }))
})
mkdirSync(output, { recursive: true })
const identity = { count, validation: hash(input), policy: actor.hash, head: policy.hash, source: hash(schedule) }
const config = join(output, 'config.json')
if (!existsSync(config)) writeFileSync(config, JSON.stringify(identity), { flag: 'wx' })
assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), identity)
const batch = source.directmlBatch
const server = directml(values.directml, folder, batch, ['--preference', path])
const boundary = { checks: 0, changed: 0, maxError: 0 }
const base = episodeSampler(actor.model, source.temperature, boundary)
const corrected = episodeSampler(actor.model, source.temperature, boundary, policy.score)

async function play(index: number) {
  const { i, decks, tier, setup } = tasks[index]
  const rng = decisionRandom(setup.seed, setup.startingPlayer)
  const episodes = [corrected(rng), base(rng)]
  const scorers = [server.scorer(MODEL.CURRENT), server.scorer(MODEL.REFERENCE)]
  const owner = setup.trial.owner
  const matchStepper = matchSteps(decks, setup)
  let turn = matchStepper.next()
  while (!turn.done) {
    const { state, step, owner: seat } = turn.value
    const side = seat === owner ? 0 : 1
    turn = matchStepper.next(await episodes[side].chooseBatched(state, seat, step, scorers[side], true))
  }
  const { match, actions } = turn.value
  assert.ok(match.result && !match.error, match.error)
  // For the first four games re-score every decision independently in TS.
  replayMatch(decks, match, actions, i === 0, undefined, undefined, (state, seat) =>
    seat === owner ? policy.choose(state, seat) : actor.policy(state, seat))
  const points = (reward(match.result.winner, owner) + 1) / 2
  const unknown = episodes.map(episode => episode.finish(match.result!.winner).unknown)

  return { i, seed: setup.seed, deckIds: setup.deckIds, tier, owner, startingPlayer: setup.startingPlayer,
    points, match, actions, unknown }
}

const markers = []
try {
  for (let offset = 0; offset < count; offset += BLOCK) {
    const file = join(output, 'duels-' + offset + '.jsonl')
    const done = file + '.json'
    const size = Math.min(count - offset, BLOCK) * PER_FIXTURE
    if (existsSync(done)) {
      const marker = JSON.parse(readFileSync(done, 'utf8'))
      assert.deepEqual(marker, { offset, size, checksum: hash(readFileSync(file)), identity })
      markers.push(marker)
      continue
    }
    const rows: string[] = []
    let completed = 0
    await runLanes(server, batch, size, async j => {
      const game = await play(offset * PER_FIXTURE + j)
      rows[j] = JSON.stringify(game)
      if (++completed % 32 === 0) console.log(new Date(), offset * PER_FIXTURE + completed, '/', tasks.length)
    })
    const data = rows.join('\n') + '\n'
    writeFileSync(file + '.part', data)
    renameSync(file + '.part', file)
    const marker = { offset, size, checksum: hash(data), identity }
    writeFileSync(done + '.part', JSON.stringify(marker))
    renameSync(done + '.part', done)
    markers.push(marker)
  }
  const stats = await server.finish()
  const result = join(output, 'complete.json')
  if (!existsSync(result)) writeFileSync(result, JSON.stringify(markers), { flag: 'wx' })
  assert.deepEqual(JSON.parse(readFileSync(result, 'utf8')), markers)
  console.log(new Date(), 'complete', stats, boundary)
} catch (error) {
  server.abort(error instanceof Error ? error : new Error(String(error)))
  throw error
}
