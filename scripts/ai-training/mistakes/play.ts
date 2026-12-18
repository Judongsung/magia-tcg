import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FIRST } from '../../../src/constants/aiSimulation.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { simulateMatch } from '../../ai-simulation/matches/match.ts'
import { saveMatch, startLog } from '../../ai-simulation/results/logs.ts'
import { ARM, trainingPool } from '../diversity/pool.ts'
import { ANALYZED, CALLS, fixtures, policies, SOURCE } from './source.ts'

const [file, output, index = '0', count = '1'] = process.argv.slice(2)
const part = Number(index)
const parts = Number(count)
const INTERVAL = 25
const POOL = 'training-pool'
if (!file || !output || !Number.isSafeInteger(part) || !Number.isSafeInteger(parts) || part < 0 || part >= parts) {
  throw new Error('Expected config.json, output folder and optional part index and count')
}

const config = JSON.parse(readFileSync(file, 'utf8'))
const nets = policies(config)
const decks = trainingPool(ARM.BASE).map(p => p.deck)
const ids = decks.map(deck => deck.id)
const byId = new Map(decks.map(deck => [deck.id, deck]))
const games = fixtures(config, ids, part, parts)
if (!games.length) throw new Error('Empty collection shard')
const schedule = { target: POOL, opponents: ids, seeds: games.map(g => g.setup.seed), first: FIRST.BOTH }
const log = startLog(decks, schedule, output)
const source = { config, part, parts, hashes: nets.hashes, catalog: await catalogHash() }
writeFileSync(join(log, SOURCE), JSON.stringify(source))
console.log(log)

for (const [i, g] of games.entries()) {
  const [left, right] = g.setup.deckIds.map(id => byId.get(id)!)
  const target = nets.current[g.current].policy
  const opponent = g.prior ? nets.prior[g.previous].policy : nets.current[g.other].policy
  const calls = [0, 0]
  const { match, actions } = simulateMatch([left, right], g.setup, undefined, undefined, undefined,
    (state, owner) => {
      calls[owner]++

      return (owner === ANALYZED ? target : opponent)(state, owner)
    })

  saveMatch(log, match, actions)
  if (!match.result || match.error) throw new Error(match.error ?? 'Unfinished game ' + match.matchId)
  const own = actions.filter(a => a.owner === ANALYZED).length
  assert.equal(calls[ANALYZED], own)
  assert.equal(calls[1], match.trial?.directPolicy ? actions.length - own : 0)
  appendFileSync(join(log, CALLS), JSON.stringify({ matchId: match.matchId, calls }) + '\n')
  if ((i + 1) % INTERVAL === 0 || i + 1 === games.length) console.log(i + 1, '/', games.length)
}
