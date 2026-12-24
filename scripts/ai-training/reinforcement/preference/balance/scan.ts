import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import { replayMatch } from '../../../../ai-simulation/matches/match.ts'
import { groupIndices, policyActions } from '../../../policy/actions.ts'
import { checkpoint } from '../../../selfplay/game.ts'
import { decisionRandom } from '../../../selfplay/turn.ts'
import { hash } from '../../planGeneration.ts'
import { sampleAction, SCORE_TOLERANCE } from '../../sampling.ts'
import { classify, KIND, type Kind } from '../dataset/classify.ts'
import { FILE } from '../dataset/format.ts'
import { frozenFeatures } from '../features.ts'
import { trainingLogs } from '../restore.ts'
import { distinguishable, sources } from '../selection.ts'
import { unusedTraining, type Offer } from './plan.ts'

const MIN_PROBABILITY = .01
const PROGRESS = 128
const [folder, archive, path] = process.argv.slice(2)
if (!path) throw new Error('Expected self-play folder, previous archive and a new inventory file')
const schedule = readFileSync(join(folder, FILE.SCHEDULE))
const plan = JSON.parse(schedule.toString())
assert.equal(plan.catalog, await catalogHash())
const actor = checkpoint(join(folder, FILE.POLICY))
assert.equal(actor.hash, plan.policy)
const encoder = frozenFeatures(actor.model)
const order = sources(plan.fixtures, plan.extension?.start)
const { remaining, digest } = unusedTraining(order, archive, hash(schedule), plan.extension?.parent)
const logs = trainingLogs(folder, plan, hash(schedule))

const offers: Offer[] = []
const counts = new Map<Kind, Set<number>>()
let inspected = 0, collisions = 0

// Rank by the less likely action. Neither the observed outcome nor alternate
// suffixes enter the inventory. Keep one proposal per type and step.
for (const [i, spec] of remaining.entries()) {
  const { matchId, fixture, start } = spec
  const game = logs.get(matchId)
  assert.equal(game.match.seed, fixture.seed)
  assert.equal(game.match.startingPlayer, start)
  const decks = [plan.roster[fixture.a], plan.roster[fixture.b]] as const
  const rng = decisionRandom(fixture.seed, game.match.startingPlayer)
  let position = 0
  replayMatch([...decks], game.match, game.actions, false, (state, entry) => {
    const row = game.decisions[position]
    if (row?.step !== entry.step) return
    position++
    const draw = sampleAction(row.scores, plan.temperature, rng)
    assert.equal(draw.selected, row.selected)
    assert.equal(row.owner, entry.owner)
    if (row.outOfTurn || row.sampled || draw.probabilities[row.selected] < MIN_PROBABILITY) return
    const others = draw.probabilities.flatMap((p, j) => j !== row.selected && p >= MIN_PROBABILITY ? [j] : [])
    if (!others.length) return
    const { candidates, sampled } = policyActions(state, entry.owner)
    assert.ok(!sampled && candidates.length === row.scores.length)
    assert.deepEqual(groupIndices(candidates), row.groups)
    assert.deepEqual(JSON.parse(JSON.stringify(candidates[row.selected].action)), entry.action)
    inspected++
    const player = state.players[entry.owner]
    const strategy = player.strategyId ?? player.deckId
    const seen = new Set<Kind>()
    let arms: number[][] | undefined
    for (const alternative of others.sort((a, b) => row.scores[b] - row.scores[a])) {
      const { kind } = classify(candidates[row.selected], candidates[alternative])
      if (seen.has(kind)) continue
      // Each recorded logit can differ from the CPU score by SCORE_TOLERANCE.
      // For close scores, check the actual inputs before spending the type's slot.
      if (Math.abs(row.scores[alternative] - row.scores[row.selected]) <= 2 * SCORE_TOLERANCE) {
        arms ??= encoder.extract(state, row.owner, candidates).arms
        if (distinguishable(arms, row.selected, [alternative]) === undefined) {
          collisions++
          continue
        }
      }
      seen.add(kind)
      const probability = Math.min(draw.probabilities[row.selected], draw.probabilities[alternative])
      offers.push({ matchId, step: row.step, alternative, kind, probability, strategy })
      if (!counts.has(kind)) counts.set(kind, new Set())
      counts.get(kind)!.add(matchId)
    }
  })
  assert.equal(position, game.decisions.length)
  if ((i + 1) % PROGRESS === 0) console.log(new Date(), 'scanned', i + 1, '/', remaining.length)
}
const supply = Object.fromEntries(Object.values(KIND).map(kind => [kind, counts.get(kind)?.size ?? 0]))
const config = { archive: digest, schedule: hash(schedule), blocks: logs.blocks, minProbability: MIN_PROBABILITY,
  unused: remaining.length, inspected, collisions, supply }
writeFileSync(path, JSON.stringify({ ...config, offers }), { flag: 'wx' })
console.log(new Date(), remaining.length, 'fixtures', inspected, 'decisions', collisions, 'collisions', offers.length, 'offers', supply)
