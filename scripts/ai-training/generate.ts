import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decks } from '../../src/catalog/decks/index.ts'
import { FIRST, SIMULATION_SEED_STRIDE } from '../../src/constants/aiSimulation.ts'
import { isValidSeed } from '../../src/game/battle/random.ts'
import { simulateSeries } from '../ai-simulation/matches/series.ts'
import { createRunDirectory, saveMatch, startLog } from '../ai-simulation/results/logs.ts'
import { teacherDeck } from './teacher.ts'

const ROOT = 'temp/ai-training-runs'
const WORKERS = 2
const PROGRESS_INTERVAL = 100
const [base, count, ...ids] = process.argv.slice(2)
const firstSeed = Number(base)
const seedCount = Number(count)

if (!isValidSeed(firstSeed) || !Number.isSafeInteger(seedCount) || seedCount < 1 || ids.length < 2 || new Set(ids).size !== ids.length) {
  throw new Error('Usage: npm run ai:generate -- <first-seed> <seeds-per-pair> <deck-id> <deck-id> ...')
}
if (!isValidSeed(firstSeed + SIMULATION_SEED_STRIDE * (seedCount * (ids.length - 1) - 1))) throw new Error('Training seeds exceed uint32')

const pool = ids.map(id => {
  const deck = decks.find(entry => entry.id === id)
  if (!deck) throw new Error('Unknown deck: ' + id)

  return teacherDeck(deck)
})
const root = createRunDirectory(ROOT)
const total = pool.length * (pool.length - 1) * seedCount
let completed = 0

console.log(root, total)
for (const [index, target] of pool.slice(0, -1).entries()) {
  const opponents = pool.slice(index + 1)
  const seeds = Array.from({ length: seedCount }, (_, i) => firstSeed + SIMULATION_SEED_STRIDE * (index * seedCount + i))
  const schedule = { target: target.id, opponents: opponents.map(deck => deck.id), seeds, first: FIRST.BOTH }
  const directory = startLog([target, ...opponents], schedule, root)

  for await (const { match, actions } of simulateSeries(target, opponents, schedule, { workers: WORKERS })) {
    saveMatch(directory, match, actions)
    if (!match.result) throw new Error(`${directory} match ${match.matchId}: ${match.error}`)
    completed++
    if (completed % PROGRESS_INTERVAL === 0) console.log(completed, '/', total)
  }
  writeFileSync(join(directory, 'complete.json'), JSON.stringify({ completed, total }) + '\n')
}
if (completed !== total) throw new Error('Incomplete simulation schedule')
