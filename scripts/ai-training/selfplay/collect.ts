import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { isValidSeed } from '../../../src/game/battle/random.ts'
import { ARM, trainingPool } from '../diversity/pool.ts'
import { BUDGET, trainingSchedule } from '../diversity/schedule.ts'
import { ROLLOUT_SEED_SCHEME } from '../policy/seeds.ts'
import { checkpoint, createCollector, SETTINGS } from './game.ts'

const [directory, path, first, previous] = process.argv.slice(2)
const firstSeed = Number(first)
if (!path || !isValidSeed(firstSeed) || !firstSeed) throw new Error('Expected output directory, policy, first seed and optional previous policy')
const current = checkpoint(path)
const prior = previous ? checkpoint(previous) : undefined
const pool = trainingPool(ARM.BASE)
const { play, columns } = createCollector(pool, current, prior)
const schedule = trainingSchedule(ARM.BASE, pool, pool, BUDGET.PILOT, firstSeed)
const consumed = new Set(schedule.map(row => row.seed))

mkdirSync(directory)
let games = 0
for (const index of schedule.keys()) {
  for (const starter of PLAYER_INDICES) {
    const game = play(schedule[index], index, starter, consumed)
    appendFileSync(join(directory, game.split + '.jsonl'), JSON.stringify(game) + '\n')
    games++
  }
  if (games % SETTINGS.progress === 0) console.log('Self-play', games, '/', schedule.length * 2)
}
writeFileSync(join(directory, 'manifest.json'), JSON.stringify({
  settings: { games: BUDGET.PILOT, ...SETTINGS }, games, pool, schedule, firstSeed, path, hash: current.hash, previous, previousHash: prior && prior.hash,
  columns, seedScheme: ROLLOUT_SEED_SCHEME,
}, null, 2))
