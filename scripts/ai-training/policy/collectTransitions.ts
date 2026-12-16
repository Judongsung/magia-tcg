import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import type { Member } from '../diversity/pool.ts'
import { SCHEDULE_FILE } from '../diversity/schedule.ts'
import { checkpoint, SETTINGS } from '../selfplay/game.ts'
import { alternatives, turnBoundary } from '../selfplay/turn.ts'
import { groupIndices, MAX_PER_SOURCE } from './actions.ts'
import { decisionBatch, decisionStats, MANIFEST } from './decisions.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { sampleWorld } from './rollout.ts'
import { deriveSeed } from './seeds.ts'
import { policyScorer } from './strategy.ts'
import { TRANSITION_COLUMNS, transitionTargets } from './transitions.ts'

const PROGRESS_INTERVAL = 20
const [source, path, directory] = process.argv.slice(2)
if (!source || !path || !directory) throw new Error('Expected diversity run, frozen policy and new output directory')
const actor = checkpoint(path)
const score = policyScorer(actor.model)
const { pool, schedule }: { pool: Member[]; schedule: unknown[] } = JSON.parse(readFileSync(join(source, SCHEDULE_FILE), 'utf8'))
const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))
const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, decisionStats()]))
const seen = new Set<string>()

mkdirSync(directory)
for await (const { match, actions } of recordedGames(source)) {
  const [left, right] = match.deckIds.map(id => decks.get(id))
  assert.ok(left && right && match.result && !match.error && match.stateHash && !seen.has(match.stateHash))
  const split = splitForSeed(match.seed)
  const batch = decisionBatch(splits[split])
  const transitions = new Map<number, { indices: number[]; outcomes: number[][][] }>()

  replayMatch([left, right], match, actions, false, (state, entry) => {
    if (state.phase !== BATTLE_PHASE.PLAYING) return
    const candidates = batch.add(state, entry)
    if (!candidates || !turnBoundary(state)) return
    const seed = deriveSeed(match.seed, match.startingPlayer, entry.step)
    const { scores } = score(state, entry.owner, candidates)
    const indices = alternatives(scores, groupIndices(candidates), SETTINGS.candidates, { randomState: seed }, undefined, candidates)
    const world = sampleWorld(state, seed)
    try {
      const outcomes = transitionTargets(world, indices.map(i => candidates[i].action), actor.policy)
      transitions.set(entry.step, { indices, outcomes })
    } catch (cause) {
      throw new Error('Transition failure at match ' + match.matchId + ' step ' + entry.step, { cause })
    }
  })

  assert.ok(batch.labels.length)
  batch.write(directory, match.seed, match.stateHash)
  const record = { hash: match.stateHash, steps: Object.fromEntries(transitions) }
  appendFileSync(join(directory, split + '.transitions.jsonl'), JSON.stringify(record) + '\n')
  seen.add(match.stateHash)
  if (seen.size % PROGRESS_INTERVAL === 0) console.log('Collected', seen.size)
}

assert.equal(seen.size, schedule.length * 2)
writeFileSync(join(directory, MANIFEST), JSON.stringify({
  source, version: POLICY_VERSION, columns: POLICY_COLUMNS, limit: MAX_PER_SOURCE, splits,
  transitions: { path, hash: actor.hash, columns: TRANSITION_COLUMNS, candidates: SETTINGS.candidates },
}, null, 2))
console.table(splits)
