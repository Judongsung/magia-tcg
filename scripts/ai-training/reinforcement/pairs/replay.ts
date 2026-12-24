import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import { replayMatch, type MatchRecord, type ActionRecord } from '../../../ai-simulation/matches/match.ts'
import { groupIndices, policyActions } from '../../policy/actions.ts'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { decisionRandom } from '../../selfplay/turn.ts'
import { checkpoint } from '../../selfplay/game.ts'
import { COMPACT_FILE, type compactRecord } from '../replay.ts'
import { sampleAction, trainedEntities } from '../sampling.ts'
import type { InferenceInput } from '../trajectory.ts'

type Game = ReturnType<typeof compactRecord> & { match: MatchRecord; actions: ActionRecord[] }
type Example = InferenceInput & { i: number; indices: [number, number]; probabilities: [number, number] }
const [folder, block, minSecond, minMass] = process.argv.slice(2)
const plan = JSON.parse(readFileSync(join(folder, 'schedule.json'), 'utf8'))
const { hash, model } = checkpoint(join(folder, 'policy.json'))
assert.equal(hash, plan.policy)
assert.equal(await catalogHash(), plan.catalog, 'Collection uses different card or hero rules')
const spec = model.context?.entities
assert.ok(spec?.observation)
const width = spec.observation.columns.length
const options = entityOptions(spec)
const roster = new Map<string, DeckDefinition>(plan.roster.map((deck: DeckDefinition) => [deck.id, deck]))

// Consume every recorded draw even when a decision will be excluded. Only
// selected states need expensive model inputs, but keep every candidate there.
function extract({ match, actions, decisions }: Game) {
  const [left, right] = match.deckIds.map(id => roster.get(id))
  assert.ok(left && right)
  const rng = decisionRandom(match.seed, match.startingPlayer)
  const selected: Example[] = []
  let i = 0
  replayMatch([left, right], match, actions, false, (state, entry) => {
    const row = decisions[i]
    if (row?.step !== entry.step) return
    i++
    const draw = sampleAction(row.scores, plan.temperature, rng)
    assert.equal(draw.selected, row.selected)
    assert.equal(draw.greedy, row.greedy)
    assert.equal(draw.oldLogProbability, row.oldLogProbability)
    assert.equal(row.owner, entry.owner)
    assert.equal(row.turn, entry.turn)
    assert.equal(row.outOfTurn, state.active !== entry.owner)
    if (row.outOfTurn || row.sampled) return

    const [a, b] = row.scores.map((_, j) => j).sort((x, y) => row.scores[y] - row.scores[x])
    const p = draw.probabilities
    if (row.groups[a] === row.groups[b] || p[b] < Number(minSecond) || p[a] + p[b] < Number(minMass)) return

    const { candidates, sampled } = policyActions(state, row.owner, undefined, false, model.featureVersion)
    assert.ok(!sampled && candidates.length === row.scores.length)
    assert.deepEqual(groupIndices(candidates), row.groups)
    assert.deepEqual(JSON.parse(JSON.stringify(candidates[row.selected].action)), entry.action)
    const { rows, entities } = entityInputs(state, row.owner, candidates, ...options)
    selected.push({ i: i - 1, indices: [a, b], probabilities: [p[a], p[b]],
      rows: Array.from(rows), entities: trainedEntities(entities, width, new Set()) })
  })
  assert.equal(i, decisions.length)

  return { id: match.matchId, selected }
}

const lines = readFileSync(join(folder, block, COMPACT_FILE), 'utf8').trim().split('\n')
for (const line of lines) {
  if (!process.stdout.write(JSON.stringify(extract(JSON.parse(line))) + '\n')) await once(process.stdout, 'drain')
}
