import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import type { BattleResult } from '../../../src/game/battle/types.ts'
import { FILE, caseId, verified, type IndexRow, type Outcome, type Position } from '../reinforcement/preference/dataset/format.ts'
import { readArchive } from '../reinforcement/preference/dataset/merge.ts'
import { inventory, LABEL_FORMAT } from '../reinforcement/preference/multi/positions.ts'
import { reward } from '../selfplay/turn.ts'
import { EXPERIMENT, transaction } from './database.ts'

type Pair = { paths: [{ result: BattleResult }, { result: BattleResult }]; points: number }
type Label = Pair & Pick<Position, 'id' | 'seed' | 'matchId' | 'step' | 'owner' | 'original' | 'alternative'> & { repeats: Pair[] }

function lines(bytes: Buffer) {
  return bytes.length ? bytes.toString().trim().split('\n') : []
}

export function comparisonWriter(db: DatabaseSync, sources: Map<number, number>, catalog: string) {
  const decision = db.prepare(`
    SELECT d.id,d.selected FROM decisions d JOIN matches m ON m.id=d.match_id
    JOIN fixtures f ON f.id=m.fixture_id JOIN partitions p ON p.fixture_id=f.id
    WHERE f.id=? AND m.starter=? AND f.pair_no*2+1+m.starter=? AND d.step=? AND d.turn=? AND d.owner=?
      AND p.experiment=? AND p.split=?`)
  const add = db.prepare('INSERT INTO comparisons VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
  const previous = db.prepare('SELECT * FROM comparisons WHERE id=?')
  const tag = db.prepare('INSERT OR IGNORE INTO comparison_tags VALUES (?,?)')
  const trial = db.prepare('INSERT INTO trials VALUES (?,?,?,?) ON CONFLICT(comparison_id,round) DO NOTHING')
  const get = db.prepare('SELECT original_points,alternative_points FROM trials WHERE comparison_id=? AND round=?')

  function record(position: Position, info: IndexRow, played: number, id = position.id) {
    const { seed, owner, turn, step, matchId, startingPlayer, original, alternative, split } = position
    assert.equal(position.id, caseId(catalog, position))
    for (const k of ['id', 'seed', 'matchId', 'step', 'turn', 'owner', 'split'] as const) assert.equal(info[k], position[k])
    const fixture = sources.get(seed)
    assert.ok(fixture)
    const row = decision.get(fixture, startingPlayer, matchId, step, turn, owner, EXPERIMENT, split)
    assert.ok(row && row.selected === played, 'Unmatched comparison ' + id)
    if (!add.run(id, row.id, original, alternative, info.kind).changes) {
      const prior = previous.get(id)!
      assert.ok(prior.decision_id === row.id && prior.original === original && prior.alternative === alternative && prior.kind === info.kind)
    }
    for (const value of info.tags) tag.run(id, value)
  }

  function outcome(info: Pick<IndexRow, 'owner' | 'id'>, round: number, pair: Pair) {
    const [a, b] = pair.paths.map(path => (reward(path.result.winner, info.owner) + 1) / 2)
    assert.equal(b - a, pair.points)
    if (!trial.run(info.id, round, a, b).changes) {
      const old = get.get(info.id, round)!
      assert.ok(old.original_points === a && old.alternative_points === b, 'Conflicting replay for ' + info.id)
    }
  }

  return { record, outcome, tag }
}

export function comparisonFixtures(db: DatabaseSync, source: { policy: string; catalog: string },
  generations: { schedule: string; blocks: string[] }[]) {
  const sources = new Map<number, number>()
  for (const generation of generations) {
    const dataset = db.prepare(`SELECT id FROM datasets WHERE schedule_hash=? AND policy_hash=? AND catalog_hash=?
      AND NOT EXISTS (SELECT 1 FROM league_runs WHERE dataset_id=datasets.id)`)
      .get(generation.schedule, source.policy, source.catalog)
    assert.ok(dataset, 'Index the source self-play collections before importing comparisons')
    const blocks = db.prepare('SELECT digest FROM batches WHERE dataset_id=? ORDER BY first_match').all(dataset.id)
    assert.deepEqual(blocks.map(b => b.digest), generation.blocks)
    for (const f of db.prepare('SELECT id,seed FROM fixtures WHERE dataset_id=?').all(dataset.id)) {
      assert.ok(!sources.has(Number(f.seed)))
      sources.set(Number(f.seed), Number(f.id))
    }
  }

  return sources
}

export async function importComparisons(db: DatabaseSync, previous: string, positions: string, labels: string) {
  const prior = readArchive(previous)
  const runs = await inventory(positions, previous)
  const complete = JSON.parse(readFileSync(join(labels, FILE.COMPLETE), 'utf8'))
  const source = JSON.parse(verified(labels, FILE.SOURCE, complete.digest).toString())
  assert.ok(source.format === LABEL_FORMAT && source.schedule === runs.schedule && source.prior === runs.prior
    && source.positions === runs.positions && source.policy === runs.plan.policy && source.catalog === runs.plan.catalog
    && source.count === runs.count && source.reused === runs.reused)
  const sources = comparisonFixtures(db, source, runs.generations)

  return transaction(db, () => {
    const { record, outcome, tag } = comparisonWriter(db, sources, source.catalog)
    const original = lines(prior.read(FILE.POSITIONS))
    const outcomes = lines(prior.read(FILE.OUTCOMES))
    const training = new Map<number, IndexRow>()
    assert.ok(original.length === prior.index.length && outcomes.length === original.length)
    for (const [i, info] of prior.index.entries()) {
      const position: Position = JSON.parse(original[i])
      const result: Outcome = JSON.parse(outcomes[i])
      assert.equal(info.id, result.id)
      record(position, info, position.original)
      outcome(info, 0, { paths: [{ result: result.result }, result.replay], points: result.points })
      if (info.split === TRAINING_SPLIT.TRAIN && result.points) training.set(info.seed, info)
    }
    for (let i = 0; i < prior.identity.rounds; i++) {
      const pending = new Map(training)
      for (const line of lines(prior.round('round-' + i + '.jsonl', i))) {
        const sample = JSON.parse(line)
        const info = pending.get(sample.seed)
        assert.ok(info && sample.round === i && info.matchId === sample.matchId && info.step === sample.step && info.owner === sample.owner)
        outcome(info, i + 1, sample)
        pending.delete(sample.seed)
      }
      assert.equal(pending.size, 0)
    }

    // Positions shared with the first collection retain their original left/right orientation.
    const pending = new Map([...runs.groups.values()].flat().map(item => [item.meta.id, item]))
    const meta = JSON.parse(readFileSync(join(positions, FILE.MANIFEST), 'utf8'))
    for (const line of lines(verified(positions, FILE.INDEX, meta.files[FILE.INDEX]))) {
      const info: IndexRow = JSON.parse(line)
      if (!pending.has(info.id)) for (const value of info.tags) tag.run(info.id, value)
    }
    for (const block of complete.markers) {
      assert.ok(block.digest === complete.digest && block.offset === runs.count - pending.size)
      const rows = lines(verified(labels, 'labels-' + block.offset + '.jsonl', block.checksum))
      assert.equal(rows.length, block.size)
      for (const line of rows) {
        const label: Label = JSON.parse(line)
        const item = pending.get(label.id)
        assert.ok(item)
        const position: Position = JSON.parse(item.line)
        for (const key of ['seed', 'matchId', 'step', 'owner', 'original', 'alternative'] as const) {
          assert.equal(position[key], label[key])
        }
        record(position, item.meta, item.meta.recorded)
        outcome(item.meta, 0, label)
        assert.equal(label.repeats.length, label.points ? source.rounds : 0)
        label.repeats.forEach((pair, i) => outcome(item.meta, i + 1, pair))
        pending.delete(label.id)
      }
    }
    assert.equal(pending.size, 0)

    return { comparisons: prior.index.length + runs.count, shared: runs.reused }
  })
}
