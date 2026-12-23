import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { DEFAULT_SEARCH_POLICY, DIFFICULTY_PREVIEWS } from '../../../src/constants/battle/ai.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { simulateMatch } from '../../ai-simulation/matches/match.ts'
import { saveMatch } from '../../ai-simulation/results/logs.ts'
import { coveragePlan, type CoveragePlan } from './coverage.ts'
import { SCHEDULE_FILE } from './schedule.ts'

const PAIRS = 'pairs'
const OUTPUT = 'recordings'
const PROGRESS_INTERVAL = 20
const [root, exclusions, parallel = '2'] = process.argv.slice(2)
const workers = Number(parallel)
if (!root || !exclusions || !Number.isSafeInteger(workers) || workers < 1) {
  throw new Error('Expected a new run directory, exclusion file and optional worker count')
}
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const scheduleFile = join(root, SCHEDULE_FILE)
const pairFile = (index: number) => join(root, PAIRS, index + '.json')
const output = join(root, OUTPUT)
const settings = { catalog: await catalogHash(), search: DEFAULT_SEARCH_POLICY, caps: DIFFICULTY_PREVIEWS }

if (isMainThread) {
  const { seeds, compositions } = read(exclusions)
  assert.ok(Array.isArray(seeds) && seeds.every(Number.isSafeInteger))
  assert.ok(Array.isArray(compositions) && compositions.every(key => typeof key === 'string'))
  const plan = coveragePlan(seeds, undefined, undefined, compositions)
  mkdirSync(join(root, PAIRS), { recursive: true })
  for (const split of Object.values(TRAINING_SPLIT)) {
    const file = split === TRAINING_SPLIT.TRAIN ? scheduleFile : join(root, split + '.json')
    const contents = JSON.stringify({ ...settings, ...plan[split] })
    if (existsSync(file)) assert.equal(readFileSync(file, 'utf8') === contents, true, 'Schedule changed: ' + file)
    else writeFileSync(file, contents)
  }
  if (existsSync(output)) throw new Error('Recordings already exist: ' + output)
  console.log('Planned pairs:', plan.train.schedule.length, 'training decks:', plan.train.pool.length)
  await Promise.all(Array.from({ length: workers }, (_, index) => new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: index, argv: [root, exclusions, parallel] })
    worker.on('error', reject)
    worker.on('exit', code => code ? reject(new Error('Failed worker ' + index)) : resolve())
  })))

  // Publish a single deterministic stream, regardless of worker completion order.
  const staging = join(root, 'assembling')
  mkdirSync(staging)
  writeFileSync(join(staging, SCHEDULE_FILE), readFileSync(scheduleFile))
  const seen = new Set<string>()
  for (const [index, pair] of plan.train.schedule.entries()) {
    const records: ReturnType<typeof simulateMatch>[] = read(pairFile(index))
    assert.equal(records.length, PLAYER_INDICES.length)
    for (const [side, { match, actions }] of records.entries()) {
      assert.equal(match.matchId, seen.size + 1)
      assert.equal(match.seed, pair.seed)
      assert.equal(match.startingPlayer, side)
      assert.deepEqual(match.deckIds, pair.deckIds)
      assert.ok(match.result && !match.error && match.stateHash && !seen.has(match.stateHash))
      seen.add(match.stateHash)
      saveMatch(staging, match, actions)
    }
  }
  renameSync(staging, output)
  console.log('Recorded games:', seen.size)
} else {
  const { pool, schedule }: CoveragePlan = read(scheduleFile)
  const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))
  for (let index = workerData; index < schedule.length; index += workers) {
    const path = pairFile(index)
    if (existsSync(path)) continue
    const { deckIds, seed } = schedule[index]
    const [a, b] = deckIds.map(id => decks.get(id))
    assert.ok(a && b)
    const records = PLAYER_INDICES.map(startingPlayer => {
      const matchId = index * PLAYER_INDICES.length + startingPlayer + 1
      const result = simulateMatch([a, b], { matchId, seed, startingPlayer, deckIds })
      if (result.match.error || !result.match.result) throw new Error('Match ' + matchId + ': ' + result.match.error)

      return result
    })
    writeFileSync(path + '.part', JSON.stringify(records))
    renameSync(path + '.part', path)
    if ((index - workerData) % (workers * PROGRESS_INTERVAL) === 0) console.log(new Date(), workerData, index)
  }
}
