import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SEARCH_POLICY } from '../../src/constants/battle/ai.ts'
import { PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { catalogHash } from '../../src/storage/battle/human.ts'
import type { BattleDecks, DeckDefinition } from '../../src/game/decks/definition.ts'
import type { MatchRecord, ActionRecord } from '../ai-simulation/matches/match.ts'
import { readRun, recordedGames } from '../ai-simulation/results/logs.ts'
import { VARIANT } from '../ai-training/inference.ts'
import type { Checkpoint } from '../ai-training/policy/league.ts'

export interface Game { match: MatchRecord; actions: ActionRecord[] }
export interface Pair {
  opponent: string
  tier: string
  decks: BattleDecks
  before: Game
  after: Game
}

const BEAM = 'beam'
const BASE_OPPONENT = 'C'
const CONFIG = 'config.json'
const COMPARISON = 'comparison.json'
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
type Config = Record<string, string> & { id: string; actor: string; base: string; plan: string; search: string }
interface Fixture { seed: number; tier: string; deckIds: [string, string] }
interface Plan { pool: { deck: DeckDefinition }[]; schedule: Fixture[]; catalog: string; search: string }
type Row = Game & Omit<Fixture, 'tier'> & { i: number; tier: string; owner: number; startingPlayer: number; points: number }

export function points({ match }: Game) {
  assert.ok(match.result && !match.error && match.trial && PLAYER_INDICES.includes(match.trial.owner),
    'Missing trial, owner or completed game ' + match.matchId)
  const winner = match.result.winner
  assert.ok(winner === null || PLAYER_INDICES.includes(winner))

  return winner === null ? .5 : Number(winner === match.trial.owner)
}

function block(dir: string, config: Config, opponent: string, i: number, fixture: Fixture) {
  const path = join(dir, opponent + '-' + i + '.json')
  const rows: Row[] = read(path)
  const games = new Map<string, Game>()
  const owners = new Set<number>()
  for (const row of rows) {
    const { match, owner, startingPlayer } = row
    assert.equal(row.points, points(row), path)
    assert.equal(row.i, i, path)
    assert.equal(row.tier, fixture.tier, path)
    assert.equal(row.seed, fixture.seed, path)
    assert.equal(match.seed, fixture.seed, path)
    assert.deepEqual(row.deckIds, fixture.deckIds, path)
    assert.deepEqual(match.deckIds, fixture.deckIds, path)
    assert.equal(match.trial!.variant, config.id, path)
    assert.equal(match.trial!.owner, owner, path)
    assert.equal(match.trial!.directPolicy, true, path)
    assert.equal(match.trial!.directOpponent, opponent !== BEAM, path)
    assert.equal(match.startingPlayer, startingPlayer, path)
    assert.ok(PLAYER_INDICES.includes(match.startingPlayer), path)
    owners.add(owner)
    const key = [owner, startingPlayer].join('/')
    assert.ok(!games.has(key), 'Duplicate seat in ' + path)
    games.set(key, row)
  }
  assert.equal(owners.size, opponent === BASE_OPPONENT ? 2 : 1, path)
  assert.equal(games.size, owners.size * PLAYER_INDICES.length, 'Incomplete starts in ' + path)

  return games
}

function opponents(directory: string, count: number) {
  const tags = new Set<string>()
  for (const name of readdirSync(directory)) {
    const match = /^([\w-]+)-(\d+)\.json$/.exec(name)
    if (!match) continue
    assert.ok(Number(match[2]) < count, 'Unexpected fixture ' + name)
    tags.add(match[1])
  }

  return [...tags].sort()
}

export async function benchmarks(before: string, after: string, path: string) {
  const [old, current]: Config[] = [before, after].map(dir => read(join(dir, CONFIG)))
  const bytes = readFileSync(path)
  const plan: Plan = JSON.parse(bytes.toString())
  const digest = createHash('sha256').update(bytes).digest('hex')
  assert.equal(plan.catalog, await catalogHash(), 'Battle catalog changed')
  assert.equal(plan.search, DEFAULT_SEARCH_POLICY)
  assert.equal(old.search, plan.search)
  assert.equal(old.plan, digest)
  const roster = new Map(plan.pool.map(({ deck }) => [deck.id, deck]))
  assert.equal(roster.size, plan.pool.length)
  const comparable = ({ id: _id, actor: _actor, ...settings }: Config) => settings
  assert.deepEqual(comparable(old), comparable(current), 'Different benchmark conditions')
  const tags = opponents(before, plan.schedule.length)
  assert.deepEqual(tags, opponents(after, plan.schedule.length), 'Opponent sets differ')
  assert.ok(tags.length && plan.schedule.length)
  for (const tag of tags) {
    if (tag !== BEAM) assert.match(tag === BASE_OPPONENT ? old.base : old[tag], /^[a-f0-9]{64}$/)
  }

  async function* pairs() {
    for (const opponent of tags) {
      for (const [i, fixture] of plan.schedule.entries()) {
        const [left, right] = fixture.deckIds.map(id => roster.get(id))
        assert.ok(left && right, 'Missing deck in plan')
        const a = block(before, old, opponent, i, fixture)
        const b = block(after, current, opponent, i, fixture)
        assert.deepEqual(new Set(a.keys()), new Set(b.keys()), 'Seat assignment changed')
        for (const [key, game] of a) {
          yield { opponent, tier: fixture.tier, decks: [left, right] as BattleDecks, before: game, after: b.get(key)! }
        }
      }
    }
  }

  return { before: old, after: current, pairs: pairs() }
}

// ai:compare --policies stores interleaved variants, with a new match ID for each one.
export function league(directory: string, before: string, after: string) {
  const config: { catalog?: string; variants: string[]; league: Checkpoint[]; schedule: {target: string; opponent: string; seeds: number[]}[] } =
    read(join(directory, COMPARISON))
  assert.ok(config.league && before !== after && [before, after].every(id => config.variants.includes(id)))
  const info = (id: string) => ({ id, actor: id === VARIANT.BASELINE ? undefined : config.league.find(m => m.name === id)!.hash })

  async function* pairs() {
    if (config.catalog !== undefined) assert.equal(config.catalog, await catalogHash(), 'League catalog changed')
    const key = (target: string, opponent: string, seed: number, owner: number, start: number) =>
      JSON.stringify([target, opponent, seed, owner, start])
    const pending = new Set<string>()
    for (const { target, opponent, seeds } of config.schedule) {
      for (const seed of seeds) for (const owner of PLAYER_INDICES) for (const start of PLAYER_INDICES) {
        const id = key(target, opponent, seed, owner, start)
        assert.ok(!pending.has(id), 'Duplicate scheduled game')
        pending.add(id)
      }
    }
    for (const dir of readdirSync(directory).sort()) {
      const folder = join(directory, dir)
      if (!existsSync(join(folder, 'run.json'))) continue
      const { decks, catalog } = readRun(folder)
      assert.ok(!catalog, 'Custom catalogs are unsupported')
      const grouped = new Map<string, Map<string, Game>>()
      for await (const game of recordedGames(folder)) {
        const { trial, seed, startingPlayer, deckIds } = game.match
        if (!trial || ![before, after].includes(trial.variant)) continue
        assert.equal(!!trial.directPolicy, trial.variant !== VARIANT.BASELINE, 'Unexpected league policy')
        assert.ok(!trial.directOpponent && !trial.opponentSearch, 'Expected default league opponent')
        const id = key(deckIds[trial.owner], deckIds[1 - trial.owner], seed, trial.owner, startingPlayer)
        const group = grouped.get(id) ?? new Map<string, Game>()
        assert.ok(!group.has(trial.variant), 'Duplicate comparison variant')
        group.set(trial.variant, game)
        grouped.set(id, group)
      }
      for (const [id, group] of grouped) {
        const a = group.get(before)
        const b = group.get(after)
        assert.ok(pending.delete(id) && a && b, 'Incomplete or unexpected league pairing ' + id)
        const [left, right] = a.match.deckIds.map(deck => decks.find(d => d.id === deck))
        assert.ok(left && right)

        yield { opponent: BEAM, tier: 'league', decks: [left, right] as BattleDecks, before: a, after: b }
      }
    }
    assert.equal(pending.size, 0, 'Incomplete league log')
  }

  return { before: info(before), after: info(after), pairs: pairs() }
}
