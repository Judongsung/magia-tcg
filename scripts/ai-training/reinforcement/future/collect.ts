// Reconstruct actual actions only. All targets are sidecars to masked policy inputs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import type { DatabaseSync } from 'node:sqlite'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { CATALOG, EXPERIMENT, openCatalog } from '../../catalog/database.ts'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { FILE, newDirectory, save } from '../preference/dataset/format.ts'
import { openSource } from '../preference/extraction/source.ts'
import { trainedEntities } from '../sampling.ts'
import { VARIANT } from '../trajectory.ts'
import { futureLabels, TARGETS } from './targets.ts'

const FORMAT = 'policy-future-v1'
const BLOCK_PAIRS = 8
const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  db: { type: 'string', default: CATALOG }, pairs: { type: 'string' },
} })
const [output, ...folders] = positionals
const limit = values.pairs === undefined ? Infinity : Number(values.pairs)
assert.ok(folders.length && (values.pairs === undefined || Number.isSafeInteger(limit) && limit > 0),
  'Expected output directory, self-play folders and optional --pairs per folder')
const file = join(folders[0], FILE.POLICY)
const actor = checkpoint(file)
const spec = actor.model.context?.entities
assert.ok(spec?.observation && spec.secondBlock && spec.zonePooling)
const width = spec.observation.columns.length
const options = entityOptions(spec)

type Preference = [number, number, number]
type Game = { split: string; hash: string; pairs: Map<number, Preference[]> }

function catalogGames(db: DatabaseSync, schedule: string) {
  const games = new Map<number, Game>()
  const fixtures = db.prepare(`
    SELECT f.pair_no*2+1+m.starter AS game, p.split, m.state_hash AS hash
    FROM datasets ds JOIN fixtures f ON f.dataset_id=ds.id JOIN matches m ON m.fixture_id=f.id
    JOIN partitions p ON p.fixture_id=f.id WHERE ds.schedule_hash=? AND p.experiment=?`)
  for (const row of fixtures.all(schedule, EXPERIMENT)) {
    games.set(Number(row.game), { split: String(row.split), hash: String(row.hash), pairs: new Map() })
  }

  // The initial comparison selected which training roots to repeat. Do not count it as a vote.
  const comparisons = db.prepare(`
    SELECT f.pair_no*2+1+m.starter AS game, d.step, c.original, c.alternative,
      avg(t.alternative_points - t.original_points) AS vote
    FROM datasets ds JOIN fixtures f ON f.dataset_id=ds.id JOIN matches m ON m.fixture_id=f.id
    JOIN partitions p ON p.fixture_id=f.id JOIN decisions d ON d.match_id=m.id
    JOIN comparisons c ON c.decision_id=d.id JOIN trials t ON t.comparison_id=c.id
    WHERE ds.schedule_hash=? AND p.experiment=? AND
      ((p.split=? AND t.round>0) OR (p.split=? AND t.round=0))
    GROUP BY c.id HAVING vote!=0`)
  for (const row of comparisons.all(schedule, EXPERIMENT, TRAINING_SPLIT.TRAIN, TRAINING_SPLIT.VALIDATION)) {
    const game = games.get(Number(row.game))!
    const step = Number(row.step)
    const pairs = game.pairs.get(step) ?? []
    pairs.push([Number(row.original), Number(row.alternative), Number(row.vote)])
    game.pairs.set(step, pairs)
  }

  return games
}

type Source = Awaited<ReturnType<typeof openSource>>

function reconstruct(source: Source, game: Source['order'][number], stored: Game, unknown: Set<string>) {
  assert.equal(stored.split, game.split)
  const labels = futureLabels()
  const rows: { step: number; turn: number; pairs: Preference[] }[] = []
  const { match } = source.replay(game, (state, entry, _next, row, candidates) => {
    if (!row || row.outOfTurn) return labels.observe(state, entry)
    assert.ok(candidates)
    const input = entityInputs(state, entry.owner, candidates, ...options)
    labels.observe(state, entry, input.entities.zones)
    const { turn, step, selected, owner, scores, sampled, oldLogProbability } = row
    const pairs = stored.pairs.get(step) ?? []
    const record = { step, turn, owner, selected, sampled, scores, oldLogProbability, pairs,
      rows: Array.from(input.rows), entities: trainedEntities(input.entities, width, unknown) }
    rows.push(record)
  })
  assert.ok(match.result && match.trial?.directPolicy && match.trial.directOpponent && match.trial.variant === VARIANT.SAMPLE)
  assert.equal(match.stateHash, stored.hash)
  const targets = labels.finish(match.result.winner)
  const decisions = rows.map(row => ({ ...row, target: targets.get(row.step)! }))

  return { seed: match.seed, starter: match.startingPlayer, split: game.split, decisions }
}

const db = openCatalog(values.db, true)
try {
  const blocks: { name: string; digest: string; seeds: number[]; splits: string[] }[] = []
  const unknown = new Set<string>()
  const seeds = new Set<number>()
  const sources = []
  let temperature: number | undefined
  newDirectory(output)
  assert.equal(save(output, FILE.POLICY, readFileSync(file)), actor.hash)
  for (const folder of folders) {
    const source = await openSource(folder, { featureVersion: actor.model.featureVersion })
    temperature ??= source.plan.temperature
    assert.equal(source.plan.policy, actor.hash)
    assert.equal(source.plan.temperature, temperature)
    const indexed = catalogGames(db, source.identity.schedule)
    assert.equal(indexed.size, source.order.length, 'Index this self-play source in the catalog first')
    const order = source.order.slice(0, limit * 2)
    sources.push({ schedule: source.identity.schedule, games: order.length })
    for (let i = 0; i < order.length; i += 2 * BLOCK_PAIRS) {
      const group = order.slice(i, i + 2 * BLOCK_PAIRS)
      const lines = group.map(game => {
        if (game.start === 0) {
          assert.ok(!seeds.has(game.fixture.seed), 'Duplicate self-play fixture')
          seeds.add(game.fixture.seed)
        }
        return JSON.stringify(reconstruct(source, game, indexed.get(game.matchId)!, unknown))
      })
      const name = 'games-' + blocks.length + '.jsonl.gz'
      const digest = save(output, name, gzipSync(lines.join('\n') + '\n', { level: 1 }))
      blocks.push({ name, digest, seeds: group.filter(g => !g.start).map(g => g.fixture.seed),
        splits: group.filter(g => !g.start).map(g => g.split) })
      console.log('Replayed', 2 * seeds.size, 'games', 'untrained fields', unknown.size)
    }
  }
  save(output, FILE.MANIFEST, JSON.stringify({ format: FORMAT, policy: actor.hash, temperature, targets: TARGETS,
    sources, blocks, unknown: [...unknown].sort() }, null, 2))
} finally {
  db.close()
}
