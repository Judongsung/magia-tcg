// Metadata and isolated inference timings only. Never start a game from the held-out schedule.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { DEFAULT_SEARCH_POLICY, DIFFICULTY_PREVIEWS } from '../../../../src/constants/battle/ai.ts'
import { DECK_DIFFICULTY } from '../../../../src/constants/decks.ts'
import { chooseDefaultAction, decisionBudget } from '../../../../src/game/ai/gameplay.ts'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import type { CoveragePlan } from '../../diversity/coverage.ts'
import { policyStrategy } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'
import { pilot, replay } from './replay.ts'
import { loadStrategy } from './score.ts'

const SAMPLES = 64
const [root, base, stage, run, manifest] = process.argv.slice(2)
const bytes = readFileSync(manifest)
const schedule = JSON.parse(bytes.toString())
assert.equal(schedule.catalog, await catalogHash())
assert.equal(schedule.search, DEFAULT_SEARCH_POLICY)
assert.deepEqual(schedule.caps, DIFFICULTY_PREVIEWS)
const plan: CoveragePlan = schedule
const decks = new Set(plan.pool.map(p => p.deck.id))
assert.ok(decks.size === 576 && plan.pool.every(p => p.deck.difficulty === DECK_DIFFICULTY.HELLFIRE))
assert.equal(new Set(plan.schedule.map(x => x.seed)).size, 288)
assert.ok(plan.schedule.every(x => x.split === TRAINING_SPLIT.TEST && x.deckIds.every(d => decks.has(d))))
assert.equal(new Set(plan.schedule.flatMap(x => x.deckIds)).size, 576)
const tiers = new Set(plan.schedule.map(x => x.tier))
assert.ok(tiers.size === 3 && [...tiers].every(t => plan.schedule.filter(x => x.tier === t).length === 96))
const { games, model } = await pilot(root, base)
const validation = games.filter(g => g.split === TRAINING_SPLIT.VALIDATION)
const decisions = validation.reduce((n,g) => n + g.record.labels.length, 0)
const sample = new Set(Array.from({ length: SAMPLES }, (_, i) => Math.floor((i + .5) * decisions / SAMPLES)))
const control = join(stage, 'control/epoch-3.json')
const agents = [policyStrategy(model), policyStrategy(JSON.parse(readFileSync(control,'utf8'))),
  loadStrategy(base, join(stage, 'regions/epoch-1.json')), loadStrategy(base, join(run, 'model/epoch-1.json'))]
const timings: number[][] = []
let cursor = 0
for (const game of validation) {
  replay(game, (state, owner) => {
    if (!sample.has(cursor++)) return
    const budget = decisionBudget(DECK_DIFFICULTY.HELLFIRE)
    const then = performance.now()
    assert.ok(chooseDefaultAction(state, owner, undefined, budget))
    const row = [performance.now() - then]
    for (const agent of agents) {
      const start = performance.now()
      assert.ok(agent(state,owner))
      row.push(performance.now() - start)
    }
    timings.push(row)
  })
}
assert.equal(timings.length, SAMPLES)
const mean = timings[0].map((_,i) => timings.reduce((sum,t) => sum+t[i], 0) / SAMPLES)
const serialSeconds = mean.slice(1).map(ms => (mean[0] + ms) * decisions / validation.length / 2 * 576 / 1000)
const result = { schedule: hash(bytes), catalog: schedule.catalog, decisions, timings, mean, serialSeconds }
writeFileSync(join(run, 'readiness.json'), JSON.stringify(result))
console.log(mean, serialSeconds)
