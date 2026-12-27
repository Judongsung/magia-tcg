import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FILE, FORMAT, verified } from '../preference/dataset/format.ts'
import { ROUNDS } from '../preference/multi/rollouts.ts'
import { hash } from '../planGeneration.ts'
import type { Comparison } from './compare.ts'
import type { Game } from './play.ts'
import type { Offer, Plan, reservations } from './schedule.ts'
import { CELLS, reserveNext } from './schedule.ts'
import { commit, type Run } from './tasks.ts'

export const LEAGUE = {
  VERSION: 'mixed-policies-v1', GAMES: 'matches.jsonl', LABELS: 'labels.jsonl',
  WORK: 'work', ARCHIVE: 'archive', REPORT: 'report.json',
} as const
export const roundName = (round: number) => 'round-' + round + '.jsonl'
const lines = (rows: unknown[]) => rows.length ? rows.map(r => JSON.stringify(r)).join('\n') + '\n' : ''

export function report(plan: Plan, games: Game[], rows: Comparison[]) {
  const tally = (ids: string[]) => {
    const result = new Map<string, number>()
    for (const id of ids) result.set(id, (result.get(id) ?? 0) + 1)
    return Object.fromEntries(result)
  }
  const repeats = rows.flatMap(x => x.repeats)
  const cells = Object.fromEntries(CELLS.map(cell => {
    const selected = rows.filter(r => r.info.cell === cell)
    return [cell, { selected: selected.length, valid: selected.filter(r => r.info.weight).length }]
  }))

  return { games: games.length, eligible: plan.eligible.length, comparisons: rows.length,
    controls: rows.filter(x => x.outcome.check).length, turns: tally(rows.map(x => String(x.position.turn))),
    informative: rows.filter(x => x.outcome.points).length, additionalPairs: repeats.length,
    valid: rows.filter(x => x.info.weight).length, weights: tally(rows.map(x => String(x.info.weight))),
    perStart: tally(plan.fixtures.flatMap(f => f.seats)), proposals: tally(rows.map(x => x.info.proposer)),
    repeatSeats: tally(repeats.flatMap(x => x.seats)), cells,
    unknown: [...new Set([...games.flatMap(g => g.unknown), ...rows.flatMap(r => r.outcome.replay.unknown),
      ...repeats.flatMap(r => r.paths.flatMap(p => p.unknown))])].sort() }
}

export function writeArchive(dir: string, run: Run, schedule: string, collection: string,
  excluded: ReturnType<typeof reservations>, games: Game[], offers: Offer[], rows: Comparison[], verify: boolean) {
  const { config, plan, catalog } = run
  const teacher = config.players.find(p => p.id === config.teacher)!
  assert.ok('policy' in teacher)
  const policy = readFileSync(teacher.policy)
  const identityPlan = JSON.parse(schedule)
  assert.equal(hash(policy), identityPlan.policy)
  const stats = report(plan, games, rows)
  const folder = join(dir, LEAGUE.ARCHIVE)
  const sub = join(folder, FILE.REPEATS)
  if (!verify) mkdirSync(sub, { recursive: true })
  function put(file: string, data: string | Buffer) {
    if (!verify) return commit(join(folder, file), data)
    const digest = hash(data)
    verified(folder, file, digest)

    return digest
  }
  const files = {
    [FILE.POLICY]: put(FILE.POLICY, policy),
    [FILE.SCHEDULE]: put(FILE.SCHEDULE, schedule),
    [FILE.POSITIONS]: put(FILE.POSITIONS, lines(rows.map(x => x.position))),
    [FILE.INDEX]: put(FILE.INDEX, lines(rows.map(x => x.index))),
    [FILE.OUTCOMES]: put(FILE.OUTCOMES, lines(rows.map(x => x.outcome))),
    [FILE.RESERVED]: put(FILE.RESERVED, JSON.stringify(reserveNext(excluded, plan, offers, identityPlan.smoke))),
    [LEAGUE.GAMES]: put(LEAGUE.GAMES, lines(games)),
    [LEAGUE.LABELS]: put(LEAGUE.LABELS, lines(rows.map(x => x.info))),
    [LEAGUE.REPORT]: put(LEAGUE.REPORT, JSON.stringify(stats, null, 2)),
  }
  const identity = { dataset: collection, policy: files[FILE.POLICY], pairs: stats.informative, rounds: ROUNDS }
  put(join(FILE.REPEATS, FILE.CONFIG), JSON.stringify(identity))
  const checksums = Array.from({ length: ROUNDS }, (_, round) => {
    const path = join(FILE.REPEATS, roundName(round))
    const digest = put(path, lines(rows.filter(r => r.repeats.length).map(r => r.repeats[round])))
    put(path + '.sha256', digest)

    return digest
  })
  const repeat = put(join(FILE.REPEATS, FILE.COMPLETE), JSON.stringify({ identity, checksums }))
  const manifest = { format: FORMAT, league: LEAGUE.VERSION, smoke: identityPlan.smoke, catalog, temperature: config.temperature, collection,
    count: rows.length, files, repeat }
  put(FILE.MANIFEST, JSON.stringify(manifest, null, 2))

  return stats
}
