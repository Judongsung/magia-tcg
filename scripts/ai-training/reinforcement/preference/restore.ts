import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import type { BattleState } from '../../../../src/game/battle/types.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../../ai-simulation/matches/match.ts'
import { policyActions } from '../../policy/actions.ts'
import { decisionRandom } from '../../selfplay/turn.ts'
import { hash } from '../planGeneration.ts'
import { COMPACT_FILE, type compactRecord } from '../replay.ts'
import { sampleAction, scoreError, SCORE_TOLERANCE } from '../sampling.ts'
import { classify } from './dataset/classify.ts'
import type { Extension } from './balance/extension.ts'
import type { Offer } from './balance/plan.ts'
import { contenders, distinguishable, type Source } from './selection.ts'
import type { frozenFeatures } from './features.ts'

type Log = ReturnType<typeof compactRecord> & { match: MatchRecord; actions: ActionRecord[] }
type Plan = { fixtures: Source['fixture'][]; roster: DeckDefinition[]; temperature: number; extension?: Extension }
type Encoder = ReturnType<typeof frozenFeatures>
type PickedMove = Offer | Pick<Offer, 'step' | 'alternative'>
const COMPLETE = 'complete.json'

// Keep the original lines, not the decoded states, while reading in seeded order.
export function trainingLogs(folder: string, plan: Plan, digest: string) {
  const lines: string[] = []
  const blocks: string[] = []
  const start = plan.extension?.start ?? 0
  const active = plan.fixtures.slice(start)
  const count = 2 * active.filter(f => f.split === TRAINING_SPLIT.TRAIN).length
  assert.ok(active.slice(0, count / 2).every(f => f.split === TRAINING_SPLIT.TRAIN))
  while (lines.length < count) {
    const directory = join(folder, 'batch-' + lines.length)
    const marker = JSON.parse(readFileSync(join(directory, COMPLETE), 'utf8'))
    assert.ok(marker.plan === digest && marker.offset === lines.length && marker.count > 0 &&
      marker.count + lines.length <= count)
    const block = readFileSync(join(directory, COMPACT_FILE))
    const checksum = hash(block)
    assert.equal(checksum, marker.files[COMPACT_FILE])
    const records = block.toString().trim().split('\n')
    assert.equal(records.length, marker.count)
    lines.push(...records)
    blocks.push(checksum)
  }

  return { blocks, get: (matchId: number): Log => JSON.parse(lines[matchId - 2 * start - 1]) }
}

function branch(state: BattleState, source: Source, row: Log['decisions'][number], entry: ActionRecord,
  randomState: number, probabilities: number[], others: number[], encoder: Encoder, pick?: PickedMove) {
  const { candidates, sampled } = policyActions(state, row.owner)
  assert.ok(!sampled && candidates.length === row.scores.length)
  if (pick) {
    assert.ok(!row.sampled && !row.outOfTurn && pick.alternative !== row.selected && probabilities[pick.alternative] > 0)
    if ('kind' in pick) {
      assert.equal(classify(candidates[row.selected], candidates[pick.alternative]).kind, pick.kind)
      assert.equal(Math.min(probabilities[row.selected], probabilities[pick.alternative]), pick.probability)
    }
  }
  const { scores, arms, group, shared } = encoder.extract(state, row.owner, candidates)
  assert.deepEqual(group, row.groups)
  const error = scoreError(scores, row.scores)
  assert.ok(error < SCORE_TOLERANCE, 'Restored logits disagree with the collection: ' + error)
  const original = row.selected
  assert.deepEqual(JSON.parse(JSON.stringify(candidates[original].action)), entry.action)
  const alternative = distinguishable(arms, original, others)
  if (alternative === undefined) return
  const { matchId, split, fixture } = source
  const evidence = { matchId, split, seed: fixture.seed, tier: fixture.tier, step: row.step, turn: row.turn,
    owner: row.owner, original, alternative, randomState, probabilities, group, scores, error,
    actions: candidates.map(c => c.action), shared, arms }

  return { state, evidence }
}

export type Branch = NonNullable<ReturnType<typeof branch>>

export function restore(plan: Plan, source: Source, game: Log, encoder: Encoder, pick?: PickedMove) {
  const { match, actions, decisions } = game
  const { a, b, seed } = source.fixture
  const left = plan.roster[a], right = plan.roster[b]
  assert.equal(match.matchId, source.matchId)
  assert.ok(match.seed === seed && match.startingPlayer === source.start && match.result && !match.error)
  assert.deepEqual(match.deckIds, [left.id, right.id])
  const rng = decisionRandom(seed, match.startingPlayer)
  let picked: Branch | undefined
  let collisions = 0, position = 0
  replayMatch([left, right], match, actions, false, (state, entry) => {
    const row = decisions[position]
    if (row?.step !== entry.step) return
    position++
    const draw = sampleAction(row.scores, plan.temperature, rng)
    assert.equal(draw.selected, row.selected)
    assert.equal(draw.greedy, row.greedy)
    assert.equal(draw.oldLogProbability, row.oldLogProbability)
    assert.equal(row.owner, entry.owner)
    assert.equal(row.turn, entry.turn)
    assert.equal(row.outOfTurn, entry.owner !== state.active)
    if (picked || (pick && pick.step !== row.step)) return
    const others = pick ? [pick.alternative] : contenders(row, draw.probabilities, source)
    if (!others.length) return
    picked = branch(state, source, row, entry, rng.randomState, draw.probabilities, others, encoder, pick)
    if (!picked || others[0] !== picked.evidence.alternative) collisions++
  })
  assert.equal(position, decisions.length)
  if (pick) assert.ok(picked || collisions, 'Planned decision is missing')

  return { picked, collisions }
}
