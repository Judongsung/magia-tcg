import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import type { BattleDecks } from '../../../src/game/decks/definition.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { auditPlans } from '../diversity/auditCoverage.ts'
import { coverageBudget, coveragePlan } from '../diversity/coverage.ts'
import { composition } from '../diversity/pool.ts'
import { deriveSeed } from '../policy/seeds.ts'
import { checkpoint } from '../selfplay/game.ts'
import { decisionRandom } from '../selfplay/turn.ts'
import { runBatched, type RecordedGame } from './batchedGames.ts'
import { directml } from './inference.ts'
import { hash } from './planGeneration.ts'
import { OPPONENT } from './policySchedule.ts'
import { extendSchedule } from './preference/balance/extension.ts'
import { FILE, FORMAT, verified } from './preference/dataset/format.ts'
import { compactRecord, COMPACT_FILE } from './replay.ts'
import { episodeSampler, VARIANT } from './trajectory.ts'
import { VALUE_PHASE } from './valueSchedule.ts'

const SEED = 20261224
const BATCH = 16
const BLOCK = 256
const SMOKE = 32
const HOLDOUT = { validation: 512, test: 512 }
const TEMPERATURE = 0.5
const TRAIN_GAMES = 4096
const { SCHEDULE, POLICY, COMPLETE, RESERVED } = FILE
const LAYOUT = 'layout.json'
const FILES = [COMPACT_FILE, 'features.f32', LAYOUT]
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  smoke: { type: 'boolean' }, games: { type: 'string' }, directml: { type: 'string' }, 'train-only': { type: 'boolean' },
  'extend-preferences': { type: 'string' }, 'skip-catalog': { type: 'boolean' }, 'plan-seed': { type: 'string' },
  'reviewed-columns': { type: 'string' },
} })
const [directory, model, exclusions] = positionals
const games = Number(values.games ?? TRAIN_GAMES)
if (positionals.length !== 3 || !values.directml || !Number.isSafeInteger(games) || games < BLOCK || games % BLOCK) {
  throw new Error('Expected output directory, model, exclusions, --directml <python> and --games in blocks of 256')
}
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const excluded = read(exclusions)
assert.ok(Array.isArray(excluded.seeds) && excluded.seeds.every(Number.isSafeInteger))
assert.ok(Array.isArray(excluded.compositions) && excluded.compositions.every((key: unknown) => typeof key === 'string'))
const base = values['extend-preferences']
const exclusionHash = hash(readFileSync(exclusions))
function previousSchedule(archive: string) {
  const { format, files } = read(join(archive, FILE.MANIFEST))
  assert.equal(format, FORMAT)
  if (files[RESERVED]) assert.equal(files[RESERVED], exclusionHash, 'Use the latest reserved.json')

  return verified(archive, SCHEDULE, files[SCHEDULE])
}

const previous = base ? previousSchedule(base) : undefined
const holdouts = values['train-only'] || previous ? { validation: 0, test: 0 } : HOLDOUT
const planSeed = Number(values['plan-seed'] ?? (previous ? deriveSeed(SEED, excluded.seeds.length) : SEED))
if (!Number.isSafeInteger(planSeed) || planSeed <= 0) throw new Error('Expected a positive integer --plan-seed')
const plans = coveragePlan(excluded.seeds, coverageBudget(games / 2), holdouts, excluded.compositions, planSeed)
const counts = auditPlans(plans, excluded)
const members = Object.values(plans).flatMap(p => p.pool)
const roster = members.map(m => m.deck)
const positions = new Map(roster.map((d, i) => [d.id, i]))
assert.equal(positions.size, roster.length)
const fixtures = Object.values(TRAINING_SPLIT).flatMap(split => plans[split].schedule.map(({ deckIds, ...f }) =>
  ({ ...f, a: positions.get(deckIds[0])!, b: positions.get(deckIds[1])! })))
const actor = checkpoint(model)
const fresh = { catalog: await catalogHash(), phase: VALUE_PHASE, policy: actor.hash,
  directmlBatch: BATCH, temperature: TEMPERATURE, counts, roster, fixtures, exclusions: exclusionHash }
const combined = previous && extendSchedule(previous, fresh, new Set(members.filter(m => m.parent).map(m => m.deck.id)))
const source = combined ?? fresh
const reviewed = new Set<string>()
if (values['reviewed-columns']) {
  const prior = read(values['reviewed-columns'])
  assert.equal(prior.policy, source.policy)
  assert.equal(prior.catalog, source.catalog)
  assert.ok(Array.isArray(prior.unknown))
  for (const key of prior.unknown) {
    assert.equal(typeof key, 'string')
    reviewed.add(key)
  }
}

function checkColumns(unknown: string[]) {
  assert.deepEqual(unknown.filter(key => !reviewed.has(key)), [], 'Inspect unknown columns before scaling up')
}

const firstFixture = combined?.extension.start ?? 0
const manifest = JSON.stringify(source)
const schedule = join(directory, SCHEDULE)
const policy = join(directory, POLICY)
mkdirSync(directory, { recursive: true })
if (!existsSync(schedule)) writeFileSync(schedule, manifest, { flag: 'wx' })
assert.equal(hash(readFileSync(schedule)), hash(manifest), 'Schedule changed on resume')
if (!existsSync(policy)) copyFileSync(model, policy)
assert.equal(hash(readFileSync(policy)), actor.hash)
const reserved = {
  seeds: [...new Set([...excluded.seeds, ...source.fixtures.map(f => f.seed)])],
  compositions: [...new Set([...excluded.compositions, ...source.roster.map(composition)])],
  runSeed: excluded.runSeed,
}
const output = join(directory, RESERVED)
if (!existsSync(output)) writeFileSync(output, JSON.stringify(reserved), { flag: 'wx' })
assert.deepEqual(read(output), JSON.parse(JSON.stringify(reserved)), 'Reserved evaluation settings changed')

const start = episodeSampler(actor.model, TEMPERATURE)
const gameAt = (index: number) => {
  const { a, b, seed } = source.fixtures[firstFixture + Math.floor(index / 2)]
  const decks: BattleDecks = [source.roster[a], source.roster[b]]
  const trial = { phase: VALUE_PHASE, variant: VARIANT.SAMPLE, owner: 0, weights: {},
    directPolicy: true, directOpponent: true } as const
  const deckIds: [string, string] = [decks[0].id, decks[1].id]

  return { decks, opponent: OPPONENT.SELF, samplingSeed: seed,
    setup: { matchId: firstFixture * 2 + index + 1, seed, startingPlayer: index % 2 as 0 | 1, deckIds, trial } }
}

function verify({ match, actions, record }: RecordedGame, full: boolean) {
  const { decks } = gameAt(match.matchId - firstFixture * 2 - 1)
  const decisions = new Map(record.decisions.map(d => [d.step, d]))
  const episode = full && start(decisionRandom(match.seed, match.startingPlayer), record.decisions.map(d => d.scores))
  const states: { health: number; deck: number; fatigue: number }[] = []
  replayMatch(decks, match, actions, false, (state, entry) => {
    if (episode) assert.deepEqual(episode.choose(state, entry.owner, entry.step), entry.action)
    const row = decisions.get(entry.step)
    if (!row) return
    assert.equal(row.owner, entry.owner)
    assert.equal(row.turn, state.turn)
    const p = state.players[entry.owner]
    states.push({ health: p.health, deck: p.deck.length, fatigue: p.fatigue })
  })
  if (episode) assert.deepEqual(episode.finish(match.result!.winner), record)
  assert.ok(states.length > 0 && states.length === record.decisions.length)

  return { match, actions, ...compactRecord(record), states }
}

const total = values.smoke ? SMOKE : fixtures.length * 2
const plan = hash(manifest)
for (let offset = 0; offset < total;) {
  const full = offset === 0
  const count = full ? SMOKE : BLOCK - offset % BLOCK
  const folder = join(directory, 'batch-' + offset)
  const marker = join(folder, COMPLETE)
  const checksums = () => Object.fromEntries(FILES.map(file => [file, hash(readFileSync(join(folder, file)))]))
  if (existsSync(marker)) {
    const previous = read(marker)
    assert.equal(previous.plan, plan)
    assert.equal(previous.count, count)
    assert.deepEqual(previous.files, checksums())
    if (full) checkColumns(previous.unknown)
    offset += count
    continue
  }
  mkdirSync(folder, { recursive: true })
  const args = ['--value-cache', folder]
  if (full) args.push('--verify-features')
  const server = directml(values.directml, directory, BATCH, args)
  const rows: ReturnType<typeof verify>[] = []
  console.log(new Date(), 'collecting', offset, count)
  const stats = await runBatched(directory, server, BATCH, count, i => gameAt(offset + i),
    game => { rows[game.index] = verify(game, full) }, TEMPERATURE)
  await server.finish()
  const layout = read(join(folder, LAYOUT))
  const unknown = [...new Set(rows.flatMap(r => r.unknown))]
  assert.equal(layout.shape[0], stats.decisions)
  if (full) assert.equal(layout.checked, stats.decisions)
  writeFileSync(join(folder, COMPACT_FILE), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
  const result = { count, offset, plan, stats, unknown, files: checksums() }
  console.log(new Date(), offset + count, '/', total, stats.decisions, layout, 'unknown', unknown.slice(0, 6), unknown.length)
  if (full) checkColumns(unknown)
  writeFileSync(marker, JSON.stringify(result))
  offset += count
}

if (!values.smoke && !values['skip-catalog']) {
  const { storePath, openCatalog, CATALOG } = await import('../catalog/database.ts')
  if (storePath(directory).startsWith('datasets/selfplay/')) {
    const { importSelfplay } = await import('../catalog/selfplay.ts')
    const db = openCatalog(CATALOG)
    try {
      console.log(await importSelfplay(db, directory))
    } finally {
      db.close()
    }
  }
}
