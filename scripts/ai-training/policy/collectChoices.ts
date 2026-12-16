import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../ai-simulation/results/logs.ts'
import type { Member } from '../diversity/pool.ts'
import { SCHEDULE_FILE } from '../diversity/schedule.ts'
import { checkpoint } from '../selfplay/game.ts'
import { MAX_PER_SOURCE, policyActions } from './actions.ts'
import { CHOICE_TASK, choiceGroups, targetAlternatives, type ChoiceTask } from './choicePairs.ts'
import { MANIFEST } from './decisions.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { PAIRED_SEEDS, pairedOutcomes } from './rollout.ts'
import { deriveSeed } from './seeds.ts'
import { confirmedPairs, promising } from './selection.ts'
import { selectionCount } from './selectionCounts.ts'
import { policyScorer } from './strategy.ts'

const SEED = { STEP: 17913, ORDER: 536, WORLD: 561087 }
const SAMPLE_SIZE = 120
const TRAIN = TRAINING_SPLIT.TRAIN

interface Position {
  hash: number
  game: string
  seed: number
  side: PlayerIndex
  turn: number
  owner: PlayerIndex
  step: number
  source: string
  played: boolean
  sampled: boolean
  decision: number
  targets: number[]
  timing: number[]
  state: BattleState
}

function trainingIndex(directory: string) {
  const rows = readFileSync(join(directory, TRAIN + '.jsonl'), 'utf8').trim().split('\n')
  const binary = readFileSync(join(directory, TRAIN + '.bin'))
  let offset = 0, decision = 0
  const games = new Map(rows.map(line => {
    const { hash, labels }: { hash: string; labels: number[][] } = JSON.parse(line)
    const steps = new Map(labels.map(([size, selected, , step]) => {
      const start = offset
      offset += size * POLICY_COLUMNS.length

      return [step, { decision: decision++, selected, rows: binary.subarray(start, offset) }] as const
    }))

    return [hash, steps] as const
  }))
  assert.equal(games.size, rows.length)
  assert.equal(offset, binary.length)

  return games
}

// The same selected position may contribute to both tasks. Spread the sample
// across sources before taking a second position from the same source.
export function balancedSample(positions: Position[], task: ChoiceTask, count: number) {
  const buckets = new Map<string, Position[]>()
  for (const p of positions) {
    if (p[task].length < 2) continue
    const bucket = buckets.get(p.source) ?? []
    bucket.push(p)
    buckets.set(p.source, bucket)
  }
  const selected = new Set<Position>()
  for (let i = 0; selected.size < count; i++) {
    const before = selected.size
    for (const bucket of buckets.values()) {
      if (bucket[i] && selected.size < count) selected.add(bucket[i])
    }
    if (before === selected.size) throw new Error('Too few eligible positions for ' + task)
  }

  return selected
}

export async function collectChoices(directory: string, proposal: string, count: number) {
  const manifest = JSON.parse(readFileSync(join(directory, MANIFEST), 'utf8'))
  assert.equal(manifest.version, POLICY_VERSION)
  assert.deepEqual(manifest.columns, POLICY_COLUMNS)
  assert.equal(manifest.limit, MAX_PER_SOURCE)
  const { model } = checkpoint(proposal)
  assert.equal(model.featureVersion, POLICY_VERSION)
  const score = policyScorer(model)
  const games = trainingIndex(directory)
  const positions: Position[] = []
  const sources: string[] = manifest.datasets?.map((path: string) =>
    JSON.parse(readFileSync(join(path, MANIFEST), 'utf8')).source) ?? [manifest.source]

  for (const source of sources) {
    const { pool }: { pool: Member[] } = JSON.parse(readFileSync(join(source, SCHEDULE_FILE), 'utf8'))
    const decks = new Map(pool.map(p => [p.deck.id, p.deck]))
    for await (const { match, actions } of recordedGames(source)) {
      const game = match.stateHash
      if (!game) throw new Error('Missing game hash')
      const steps = games.get(game)
      if (!steps) continue
      const [left, right] = match.deckIds.map(id => decks.get(id))
      assert.ok(left && right)
      const chosen = new Map<string, Position>()
      replayMatch([left, right], match, actions, false, (state, { owner, action, step }) => {
        const ref = steps.get(step)
        if (!ref || owner !== state.active) return
        const { candidates, selected, sampled } = policyActions(state, owner, action)
        if (!candidates.some(c => selectionCount(c) !== undefined)) return
        const { rows, scores } = score(state, owner, candidates)
        assert.equal(ref.selected, selected)
        assert.ok(ref.rows.equals(new Uint8Array(rows.buffer)))
        for (const group of choiceGroups(state, owner, candidates, scores)) {
          const key = [state.turn, group.source].join('/')
          const hash = deriveSeed(match.seed, match.startingPlayer, step, group.best, SEED.STEP)
          if ((chosen.get(key)?.hash ?? Infinity) <= hash) continue
          const targets = targetAlternatives(candidates, group.targets, selected, rows)
          const timing = group.others === undefined ? [] : [group.best, group.others]
          if (!timing.length && targets.length < 2) continue
          chosen.set(key, { hash, game, seed: match.seed, side: match.startingPlayer, turn: state.turn, owner, step,
            source: group.source, played: group.indices.includes(selected), sampled, decision: ref.decision,
            targets, timing, state: { ...state, history: [] } })
        }
      })
      positions.push(...chosen.values())
      games.delete(game)
    }
  }
  assert.equal(games.size, 0, 'Missing training replays')
  positions.sort((a, b) => deriveSeed(a.hash, SEED.ORDER) - deriveSeed(b.hash, SEED.ORDER))
  const timing = balancedSample(positions, CHOICE_TASK.TIMING, count)
  const targets = balancedSample(positions, CHOICE_TASK.TARGETS, count)

  return positions.filter(p => timing.has(p) || targets.has(p)).map(p =>
    ({ ...p, timingStudy: timing.has(p), targetsStudy: targets.has(p) }))
}

if (import.meta.main) {
  const [directory, proposal, output] = process.argv.slice(2)
  if (!directory || !proposal || !output) throw new Error('Expected a dataset, proposal policy and new JSONL path')
  const { transitions } = JSON.parse(readFileSync(join(directory, MANIFEST), 'utf8'))
  const actor = checkpoint(transitions.path)
  assert.equal(actor.hash, transitions.hash)
  const cases = await collectChoices(directory, proposal, SAMPLE_SIZE)
  writeFileSync(output, '', { flag: 'wx' })
  for (const { state, ...row } of cases) {
    const { candidates } = policyActions(state, row.owner)
    const ids = [...new Set([...(row.timingStudy ? row.timing : []), ...(row.targetsStudy ? row.targets : [])])]
    const moves = ids.map(i => candidates[i].action)
    const seeds = Array.from({ length: PAIRED_SEEDS * 2 }, (_, i) => deriveSeed(row.hash, SEED.WORLD, i))
    const initial = pairedOutcomes(state, moves, seeds.slice(0, PAIRED_SEEDS), actor.policy)
    const fresh = promising(initial) ? pairedOutcomes(state, moves, seeds.slice(PAIRED_SEEDS), actor.policy) : []
    const pairs = fresh.length ? confirmedPairs(initial, fresh).map(([i, j]) => [ids[i], ids[j]]) : []

    appendFileSync(output, JSON.stringify({ ...row, ids, seeds, outcomes: [...initial, ...fresh], pairs }) + '\n')
  }
}
