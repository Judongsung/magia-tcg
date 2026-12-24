import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import { decisionRandom } from '../../../selfplay/turn.ts'
import { hash } from '../../planGeneration.ts'
import { sampleAction, SCORE_TOLERANCE, scoreError } from '../../sampling.ts'
import { FILE, FORMAT, verified, type Position } from '../dataset/format.ts'
import { inspectPosition } from '../dataset/position.ts'
import { FORMAT as POSITIONS, type ExtractedIndex } from '../extraction/game.ts'
import type { openSource } from '../extraction/source.ts'
import type { frozenFeatures } from '../features.ts'
import type { Branch } from '../restore.ts'
import { sources, type Source } from '../selection.ts'

export const LABEL_FORMAT = 'multi-preferences-v1'
type Sample = { line: string; meta: ExtractedIndex }
type SourceLogs = Awaited<ReturnType<typeof openSource>>
type Encoder = ReturnType<typeof frozenFeatures>
export type Task = { id: string; root: Branch; recorded: number; game: ReturnType<SourceLogs['replay']> }

export async function inventory(folder: string, prior: string) {
  const manifest = (path: string) => readFileSync(join(path, FILE.MANIFEST))
  const bytes = manifest(folder), baseline = manifest(prior)
  const current = JSON.parse(bytes.toString()), old = JSON.parse(baseline.toString())
  assert.equal(current.format, POSITIONS)
  assert.equal(old.format, FORMAT)
  assert.equal(current.catalog, await catalogHash())
  assert.equal(current.catalog, old.catalog)
  for (const file of [FILE.SCHEDULE, FILE.POLICY]) assert.equal(current.files[file], old.files[file])
  const schedule = verified(folder, FILE.SCHEDULE, current.files[FILE.SCHEDULE])
  const plan = JSON.parse(schedule.toString())
  assert.ok(plan.catalog === current.catalog && plan.policy === current.files[FILE.POLICY] && plan.temperature === old.temperature)
  const fixtures = new Map(sources(plan.fixtures).map(item => [item.fixture.seed, item]))
  const ids = new Set<string>()
  const previous = verified(prior, FILE.INDEX, old.files[FILE.INDEX]).toString().trim().split('\n')
  for (const line of previous) {
    const row = JSON.parse(line)
    const fixture = fixtures.get(row.seed)
    assert.ok(fixture && fixture.split === row.split && fixture.matchId === row.matchId)
    ids.add(row.id)
  }
  assert.ok(ids.size === previous.length && ids.size === old.count)
  const groups = new Map<number, Sample[]>()
  const lines = verified(folder, FILE.POSITIONS, current.files[FILE.POSITIONS]).toString().trim().split('\n')
  const meta = verified(folder, FILE.INDEX, current.files[FILE.INDEX]).toString().trim().split('\n')
  assert.ok(lines.length === current.count && meta.length === lines.length)
  const seen = new Set<string>()
  let reused = 0
  for (const [i, line] of lines.entries()) {
    const row: ExtractedIndex = JSON.parse(meta[i])
    const fixture = fixtures.get(row.seed)
    assert.ok(fixture && fixture.split === TRAINING_SPLIT.TRAIN && row.split === fixture.split && row.matchId === fixture.matchId)
    assert.ok(!seen.has(row.id) && JSON.parse(line).id === row.id)
    seen.add(row.id)
    if (ids.has(row.id)) {
      reused++
      continue
    }
    if (!groups.has(row.matchId)) groups.set(row.matchId, [])
    groups.get(row.matchId)!.push({ line, meta: row })
  }

  return { plan, groups, generations: current.generations, positions: hash(bytes), prior: hash(baseline),
    schedule: hash(schedule), count: seen.size - reused, reused }
}

// Reconstruct once per game. Advance the sampling stream for every real
// decision, including truncated lists and choices on the opponent's turn.
export function tasks(logs: SourceLogs, source: Source, rows: Sample[], encoder: Encoder) {
  assert.ok(source.start === 0 || source.start === 1)
  const rng = decisionRandom(source.fixture.seed, source.start)
  const roots: Omit<Task, 'game'>[] = []
  const game = logs.replay(source, (state, entry, _next, saved, legal) => {
    if (!saved) return
    const draw = sampleAction(saved.scores, logs.plan.temperature, rng)
    assert.equal(draw.selected, saved.selected)
    const next = rows[roots.length]
    if (next?.meta.step !== entry.step) return
    const { meta } = next
    const pos: Position = JSON.parse(next.line)
    const { id, seed, matchId, tier, split, step, turn, owner, original, alternative, actions } = pos
    assert.ok(legal && meta.recorded === saved.selected && meta.id === id && meta.seed === seed && meta.matchId === matchId)
    assert.ok(step === entry.step && turn === entry.turn && owner === entry.owner && tier === source.fixture.tier)
    assert.ok(split === source.split && pos.startingPlayer === source.start)
    inspectPosition(pos, state, logs.plan.catalog)
    const { scores, arms, group, shared } = encoder.extract(state, owner, legal)
    const error = scoreError(scores, saved.scores)
    assert.ok(error < SCORE_TOLERANCE && arms[original].some((x, i) => x !== arms[alternative][i]))
    assert.deepEqual(group, saved.groups)
    const evidence = { seed, matchId, tier, split, step, turn, owner, original, alternative, actions,
      randomState: rng.randomState, probabilities: draw.probabilities, scores, arms, group, shared, error }
    roots.push({ id, root: { state, evidence }, recorded: saved.selected })
  })
  assert.equal(roots.length, rows.length)

  return roots.map(item => ({ ...item, game }))
}
