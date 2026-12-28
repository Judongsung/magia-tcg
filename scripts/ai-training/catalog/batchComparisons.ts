import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import type { BattleResult, BattleState } from '../../../src/game/battle/types.ts'
import { vote } from '../reinforcement/league/compare.ts'
import { caseId, FILE, fingerprint, verified } from '../reinforcement/preference/dataset/format.ts'
import { inspectPosition } from '../reinforcement/preference/dataset/position.ts'
import { openSource } from '../reinforcement/preference/extraction/source.ts'
import { ROUNDS } from '../reinforcement/preference/multi/rollouts.ts'
import type { Branch } from '../reinforcement/preference/restore.ts'
import type { Source } from '../reinforcement/preference/selection.ts'
import { comparisonFixtures, comparisonWriter } from './comparisons.ts'
import { transaction } from './database.ts'

const BATCH = { ORIGINAL: 'original', COMPARISONS: 'comparisons', SELECTION: 'selection.json',
  INITIAL: 'initial.json', REPEATS: 'repeat.json' }
type Logs = Awaited<ReturnType<typeof openSource>>
type Pair = { original: { result: BattleResult }; alternative: { result: BattleResult }; points: number }
type Offer = { seed: number; matchId: number; step: number; alternative: number; kind: string; tags: string[] }
type Row = Offer & { evidence: Branch['evidence']; pairs: Pair[] }
type Label = Offer & { owner: number; split: string; initial_points: number; repeat_points: number[];
  direction: number; weight: number }

// These older paired batches have one shared policy and no independent proposer.
// Recover the canonical case ID from the original pre-decision state.
function restoreCase(logs: Logs, spec: Source, evidence: Row['evidence']) {
  const { seed, matchId, owner, step, actions, original, alternative, split, turn, tier } = evidence
  assert.ok(seed === spec.fixture.seed && spec.matchId === matchId && spec.fixture.tier === tier)
  assert.ok(split === TRAINING_SPLIT.TRAIN && spec.split === split)
  let root: BattleState | undefined
  const game = logs.replay(spec, (state, entry, _next, decision, candidates) => {
    if (entry.step !== step) return
    assert.ok(decision && candidates && decision.selected === original && owner === decision.owner && decision.turn === turn)
    root = state
  })
  assert.ok(root, 'Missing source step')
  const stateHash = fingerprint(root)
  const id = caseId(logs.plan.catalog, { stateHash, actions, original, alternative, owner })
  const { deckIds, startingPlayer } = game.match
  const prefix = game.actions.slice(0, step - 1).map(({ owner, action }) => ({ owner, action }))
  const position = { id, seed, matchId, owner, step, actions, original, alternative, split, turn, tier,
    stateHash, deckIds, startingPlayer, prefix }
  const { index } = inspectPosition(position, root, logs.plan.catalog)

  return { position, index, result: game.match.result }
}

export async function importBatchComparisons(db: DatabaseSync, folder: string) {
  const dir = join(folder, BATCH.COMPARISONS)
  const meta = JSON.parse(readFileSync(join(dir, FILE.MANIFEST), 'utf8'))
  const text = (name: string) => verified(dir, name, meta.files[name]).toString()
  const selection = JSON.parse(text(BATCH.SELECTION))
  const logs = await openSource(join(folder, BATCH.ORIGINAL))
  assert.ok(meta.original_schedule === logs.identity.schedule && selection.schedule === meta.original_schedule)
  assert.ok(meta.policy === logs.plan.policy && selection.policy === meta.policy)
  assert.ok(meta.catalog === logs.plan.catalog && selection.catalog === meta.catalog)
  const fixtures = comparisonFixtures(db, logs.plan, [logs.identity])
  const bySeed = new Map(logs.order.map(spec => [spec.fixture.seed, spec]))
  const rows: Row[] = JSON.parse(text(BATCH.INITIAL))
  const repeats: Row[] = JSON.parse(text(BATCH.REPEATS))
  const labels: Label[] = text(FILE.INDEX).trimEnd().split('\n').map(s => JSON.parse(s))
  const pending = new Map(repeats.map(row => [row.seed, row]))
  assert.ok(rows.length === meta.initial && rows.length === labels.length && rows.length === selection.offers.length)
  assert.ok(repeats.length === meta.informative && pending.size === repeats.length && repeats.length * ROUNDS === meta.additional_pairs)

  return transaction(db, () => {
    const { record, outcome } = comparisonWriter(db, fixtures, meta.catalog)
    let valid = 0
    for (const [i, row] of rows.entries()) {
      const { evidence, pairs, ...offer } = row
      const { owner, split, initial_points, repeat_points, direction, weight, ...key } = labels[i]
      assert.deepEqual(key, offer)
      assert.deepEqual(selection.offers[i], offer)
      assert.ok(evidence.owner === owner && evidence.split === split && pairs.length === 1 && pairs[0].points === initial_points)
      for (const k of ['seed', 'matchId', 'step', 'alternative'] as const) assert.equal(offer[k], evidence[k])
      const spec = bySeed.get(row.seed)
      assert.ok(spec && bySeed.delete(row.seed), 'Repeated or unknown training seed')
      const { position, index, result } = restoreCase(logs, spec, evidence)
      assert.deepEqual(pairs[0].original.result, result)
      assert.equal(index.kind, row.kind)
      assert.ok(row.tags.every(tag => index.tags.includes(tag)))
      record(position, index, position.original)
      const extra = pending.get(row.seed)
      assert.equal(extra?.pairs.length ?? 0, initial_points ? ROUNDS : 0)
      if (extra) {
        assert.deepEqual(extra.evidence, evidence)
        pending.delete(row.seed)
      }
      const rounds = extra?.pairs ?? []
      assert.deepEqual(rounds.map(r => r.points), repeat_points)
      const signed = vote(repeat_points)
      assert.ok(weight === Math.abs(signed) && direction === Math.sign(signed))
      if (weight) valid++
      for (const [round, pair] of [...pairs, ...rounds].entries()) {
        outcome(index, round, { paths: [pair.original, pair.alternative], points: pair.points })
      }
    }
    assert.equal(pending.size, 0)
    assert.equal(valid, meta.valid)

    return { comparisons: rows.length, repeats: repeats.length * ROUNDS, valid }
  })
}
