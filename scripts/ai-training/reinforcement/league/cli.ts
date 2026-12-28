import assert from 'node:assert/strict'
import { existsSync, globSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { CATALOG, storePath } from '../../catalog/database.ts'
import { FILE, verified } from '../preference/dataset/format.ts'
import { hash } from '../planGeneration.ts'
import { LEAGUE, writeArchive } from './archive.ts'
import { freezeHistory } from './history.ts'
import { loadPool, readPool } from './pool.ts'
import { balance, reservations, schedule } from './schedule.ts'
import { commit, workers } from './tasks.ts'

const COMMAND = { PLAN: 'plan', COLLECT: 'collect', VERIFY: 'verify', RESERVE: 'reserve' } as const
const DEFAULT = { GAMES: 1024, WORKERS: 1, RATE: 0.75, POOL: 'pool.json', SMOKE: 20, MAX_WORKERS: 8 }
const CONTROL_REPLAYS = 8
const USAGE = 'npm run ai:league -- <plan|collect|verify> <run-dir> --seed N [--exclude exclusions.json | --smoke] ' +
  '[--pool pool.json] [--games 1024] [--workers 1] [--fixed] [--resume] [--db catalog.sqlite | --skip-catalog]\n' +
  'npm run ai:league -- reserve <new.json> --history <cloud-b-folder> [--smoke]'
const { positionals: [command, dir, ...other], values: args } = parseArgs({ allowPositionals: true, options: {
  pool: { type: 'string' }, exclude: { type: 'string' }, seed: { type: 'string' }, games: { type: 'string' },
  workers: { type: 'string' }, fixed: { type: 'boolean' }, resume: { type: 'boolean' }, smoke: { type: 'boolean' },
  help: { type: 'boolean' }, history: { type: 'string' },
  db: { type: 'string' }, 'skip-catalog': { type: 'boolean' },
} })
if (args.help) {
  console.log(USAGE)
  process.exit(0)
}

const verify = command === COMMAND.VERIFY
const smoke = !!args.smoke
if (command === COMMAND.RESERVE) {
  if (!dir || !args.history || other.length || Object.keys(args).some(k => !['history', 'smoke'].includes(k))) {
    throw new Error(USAGE)
  }
  console.log(freezeHistory(args.history, dir, smoke))
  process.exit(0)
}
const games = Number(args.games ?? (smoke ? DEFAULT.SMOKE : DEFAULT.GAMES))
const count = Number(args.workers ?? DEFAULT.WORKERS)
if (!Object.values<string>(COMMAND).includes(command) || !dir || args.history || other.length || (!args.exclude && !smoke) ||
  !args.seed || !Number.isSafeInteger(count) || count < 1 || count > DEFAULT.MAX_WORKERS ||
  !Number.isSafeInteger(games) || games < 2 || games % 2 || games > DEFAULT.GAMES ||
  (args.db === '' || (args.db && args['skip-catalog'])) ||
  ((args.resume || args.db || args['skip-catalog']) && command !== COMMAND.COLLECT)) throw new Error(USAGE)

const autoCatalog = !smoke && !args['skip-catalog'] && storePath(dir).startsWith('datasets/league/')
const database = args.db ?? (autoCatalog ? CATALOG : undefined)
if (smoke && database && storePath(database) === CATALOG) throw new Error('Use a separate smoke-test database')

const config = readPool(args.pool ?? join(import.meta.dirname, DEFAULT.POOL))
const excluded = reservations(args.exclude)
assert.ok(!excluded.smoke || smoke, 'A smoke-test snapshot cannot be used for training')
const plan = schedule(config, games, Number(args.seed), excluded)
assert.ok(plan.eligible.length, 'No training fixtures. Increase the number of games.')
const { entries: players, policy } = loadPool(config)
const catalog = await catalogHash()
const rotate = !args.fixed
const run = { config, players, catalog, plan, rotate }
const target = Math.ceil(plan.fixtures.length * DEFAULT.RATE)
// Resume must also detect changes outside this CLI, particularly battle rules and beam profiles.
const inputs = [
  'src/{catalog,constants,game}/**/*.ts', 'src/data/ai/**/*.json', 'src/storage/battle/human.ts',
  'scripts/ai-simulation/matches/match.ts', 'scripts/ai-training/{diversity,policy,selfplay}/**/*.ts',
  'scripts/ai-training/{model,teacher,extract}.ts', 'scripts/ai-training/reinforcement/{league,preference}/**/*.{ts,json}',
  'scripts/ai-training/reinforcement/{planGeneration,sampling}.ts',
]
const files = globSync(inputs).map(f => f.replaceAll('\\', '/')).sort()
assert.ok(files.includes('scripts/ai-training/reinforcement/league/cli.ts'), 'Run from the game repository root')
const producer = hash(JSON.stringify(files.map(f => [f, hash(readFileSync(f, 'utf8').replaceAll('\r\n', '\n'))])))
const source = JSON.stringify({ ...plan, league: LEAGUE.VERSION, catalog, players, policy, teacher: config.teacher,
  temperature: config.temperature, smoke, rotate, producer, target })
const digest = hash(source)
console.log({ command, games, target, eligible: plan.eligible.length, smoke, rotate, digest, players: players.map(p => p.id) })
if (command !== COMMAND.PLAN) {
  const work = join(dir, LEAGUE.WORK)
  if (verify || args.resume) {
    verified(dir, FILE.SOURCE, digest)
  } else {
    assert.ok(!existsSync(dir), 'Use a fresh directory or --resume')
    mkdirSync(work, { recursive: true })
    commit(join(dir, FILE.SOURCE), source)
  }
  const eligible = new Set(plan.eligible)
  await workers(run, count, verify ? undefined : work, digest, async send => {
    const logs = await send(Array.from({ length: games }, (_, i) => ({ matchId: i + 1, collect: eligible.has(i + 1) })))
    const offers = plan.eligible.flatMap(id => logs[id - 1].offers).filter(o =>
      !excluded.cases.has([o.seed, o.matchId, o.step].join('/')))
    const picks = balance(offers, target, excluded.counts, plan.seed)
    assert.ok(picks.length, 'No comparable positions. Increase the number of games or check the policy pool.')
    console.log('Balanced comparisons', picks.length, '/', target)
    const rows = await send(picks.map((offer, i) => ({ game: logs[offer.matchId - 1], offer, check: i < CONTROL_REPLAYS })))
    const stats = writeArchive(dir, run, source, digest, excluded, logs, picks, rows, verify)
    const { cells, unknown, ...summary } = stats
    console.log({ ...summary, cells: Object.values(cells).filter(v => v.selected).length, unknown: unknown.length, verify })
  })
  if (database && !verify) {
    const { openCatalog } = await import('../../catalog/database.ts')
    const { importLeague } = await import('../../catalog/league.ts')
    const db = openCatalog(database)
    try {
      console.log(await importLeague(db, join(dir, LEAGUE.ARCHIVE), smoke))
    } finally {
      db.close()
    }
  }
}
