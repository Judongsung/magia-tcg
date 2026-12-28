import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { LEAGUE, roundName } from '../reinforcement/league/archive.ts'
import { vote, type Comparison } from '../reinforcement/league/compare.ts'
import { followSeats, type Game } from '../reinforcement/league/play.ts'
import type { Plan } from '../reinforcement/league/schedule.ts'
import type { Run } from '../reinforcement/league/tasks.ts'
import { hash } from '../reinforcement/planGeneration.ts'
import { FILE, type Position, type Outcome } from '../reinforcement/preference/dataset/format.ts'
import { readArchive } from '../reinforcement/preference/dataset/merge.ts'
import { restorePosition } from '../reinforcement/preference/dataset/position.ts'
import { ROUNDS } from '../reinforcement/preference/multi/rollouts.ts'
import { sources } from '../reinforcement/preference/selection.ts'
import { comparisonWriter } from './comparisons.ts'
import { checkScope, insert, storePath, transaction } from './database.ts'
import { writeLeagueGames } from './leagueGames.ts'
import { policyRegistry } from './policies.ts'

type Schedule = Plan & Pick<Run, 'catalog' | 'players' | 'rotate'> & {
  teacher: string; policy: string; league: string; producer: string; temperature: number; smoke: boolean
}
type Repeat = Comparison['repeats'][number]

function lines<T>(bytes: Buffer): T[] {
  return bytes.length ? bytes.toString().trimEnd().split('\n').map(line => JSON.parse(line)) : []
}

async function readLeague(folder: string, allowSmoke: boolean) {
  const input = readArchive(folder)
  const { meta, read, identity, index } = input
  const plan: Schedule = JSON.parse(read(FILE.SCHEDULE).toString())
  assert.ok(plan.league === LEAGUE.VERSION && meta.league === plan.league, 'Expected a mixed policy archive')
  assert.ok(typeof plan.smoke === 'boolean' && meta.smoke === plan.smoke && (!plan.smoke || allowSmoke),
    'Smoke data requires a separate test catalog')
  assert.equal(meta.collection, meta.files[FILE.SCHEDULE])
  assert.equal(plan.policy, meta.files[FILE.POLICY])
  assert.equal(plan.catalog, meta.catalog)
  assert.equal(plan.catalog, await catalogHash(), 'Card catalog mismatch')
  assert.ok(typeof plan.rotate === 'boolean' && plan.temperature > 0 && meta.temperature === plan.temperature)
  const eligible = sources(plan.fixtures).filter(s => s.split === TRAINING_SPLIT.TRAIN)
  assert.deepEqual(plan.eligible, eligible.map(s => s.matchId))
  read(FILE.POLICY)
  read(FILE.RESERVED)
  read(LEAGUE.REPORT)
  const games = lines<Game>(read(LEAGUE.GAMES))
  const positions = lines<Position>(read(FILE.POSITIONS))
  const outcomes = lines<Outcome>(read(FILE.OUTCOMES))
  const labels = lines<Comparison['info']>(read(LEAGUE.LABELS))
  assert.ok(games.length === plan.fixtures.length * PLAYER_INDICES.length)
  assert.ok([positions, outcomes, labels].every(rows => rows.length === index.length))
  assert.equal(new Set(positions.map(p => p.seed)).size, positions.length)
  assert.equal(identity.rounds, ROUNDS)
  assert.equal(identity.pairs, outcomes.filter(r => r.points).length)
  const rounds = Array.from({ length: ROUNDS }, (_, i) => {
    const rows = lines<Repeat>(input.round(roundName(i), i))
    const byId = new Map(rows.map(r => [r.id, r]))
    assert.ok(rows.length === identity.pairs && byId.size === rows.length)

    return byId
  })

  return { plan, games, positions, outcomes, labels, index, rounds, digest: input.digest,
    matches: meta.files[LEAGUE.GAMES] as string, schedule: meta.collection as string }
}

type Archive = Awaited<ReturnType<typeof readLeague>>

function writeComparisons(db: DatabaseSync, archive: Archive, fixtures: Map<number, number>, player: (id: string) => number) {
  const { plan, games, labels, positions, index, outcomes, rounds } = archive
  const decks = new Map(plan.roster.map(d => [d.id, d]))
  const writer = comparisonWriter(db, fixtures, plan.catalog)
  const propose = db.prepare('INSERT INTO league_proposals VALUES (?,?,?)')
  const assign = db.prepare('INSERT INTO repeat_seats VALUES (?,?,?,?)')
  const eligible = new Set(plan.eligible)

  for (const [i, pos] of positions.entries()) {
    const { id, seed, step, owner, original, alternative, matchId } = pos
    const label = labels[i], outcome = outcomes[i]
    const { actions, match, offers } = games[matchId - 1]
    const fixture = plan.fixtures[Math.floor((matchId - 1) / PLAYER_INDICES.length)]
    const offer = offers.find(o => o.step === step)
    assert.ok(eligible.has(matchId) && pos.split === TRAINING_SPLIT.TRAIN && pos.tier === fixture.tier)
    assert.ok(seed === match.seed && pos.startingPlayer === match.startingPlayer && owner === actions[step - 1].owner)
    assert.deepEqual(pos.deckIds, match.deckIds)
    assert.deepEqual(pos.prefix, actions.slice(0, step - 1).map(a => ({ owner: a.owner, action: a.action })))
    assert.deepEqual(pos.actions[original], actions[step - 1].action)
    assert.deepEqual(restorePosition(pos, decks, plan.catalog).index, index[i])
    for (const k of ['id', 'seed', 'step', 'matchId', 'turn', 'tier', 'split', 'owner', 'original', 'alternative'] as const) {
      assert.equal(label[k], pos[k])
    }
    assert.deepEqual(label.seats, fixture.seats, 'Label seats mismatch')
    assert.ok(offer && offer.proposer === label.proposer && offer.cell === label.cell &&
      offer.original === original && offer.alternative === alternative, 'Unmatched alternative proposal')
    assert.deepEqual(outcome.probabilities, offer.probabilities)
    assert.ok(outcome.id === id && outcome.points === label.initial && outcome.finalHash === match.stateHash)
    assert.deepEqual(outcome.result, match.result)
    // Fixed and rotating follow-ups can share an identical position and action pair.
    const key = hash(archive.schedule + '/' + id)
    const ref = { id: key, owner }
    writer.record(pos, index[i], original, key)
    propose.run(key, id, player(label.proposer))
    writer.outcome(ref, 0, { paths: [{ result: outcome.result }, outcome.replay], points: outcome.points })
    const points: number[] = []
    if (outcome.points) {
      const seats = followSeats(plan.players, fixture.seats, seed, step, ROUNDS)
      for (const [r, pending] of rounds.entries()) {
        const repeat = pending.get(id)
        assert.ok(repeat && repeat.round === r && repeat.paths.length === 2, 'Missing repeat ' + id)
        for (const k of ['seed', 'step', 'matchId', 'turn', 'owner', 'tier', 'split'] as const) assert.equal(repeat[k], pos[k])
        assert.deepEqual(repeat.actions, [pos.actions[original], pos.actions[alternative]])
        assert.deepEqual(repeat.seats, plan.rotate ? seats[r + 1] : fixture.seats, 'Unexpected repeat seats')
        writer.outcome(ref, r + 1, { paths: [repeat.paths[0], repeat.paths[1]], points: repeat.points })
        for (const seat of PLAYER_INDICES) assign.run(key, r + 1, seat, player(repeat.seats[seat]))
        points.push(repeat.points)
        pending.delete(id)
      }
    }
    assert.deepEqual(points, label.repeats)
    const signed = vote(points)
    assert.ok(label.vote === signed && label.weight === Math.abs(signed) && label.direction === Math.sign(signed))
  }
  for (const pending of rounds) assert.equal(pending.size, 0)
}

export async function importLeague(db: DatabaseSync, folder: string, allowSmoke = false) {
  const archive = await readLeague(folder, allowSmoke)
  const { plan, games, index, digest, schedule } = archive
  const path = storePath(folder)
  const summary = { folder: path, games: games.length, comparisons: index.length }

  return transaction(db, () => {
    checkScope(db, plan.smoke)
    const existing = db.prepare(`SELECT d.folder,l.manifest_hash FROM datasets d
      LEFT JOIN league_runs l ON l.dataset_id=d.id WHERE d.schedule_hash=?`).get(schedule)
    if (existing) {
      assert.ok(existing.folder === path && existing.manifest_hash === digest, 'League archive changed after import')

      return { ...summary, reused: true }
    }
    const dataset = insert(db, 'INSERT INTO datasets(folder,schedule_hash,policy_hash,catalog_hash,temperature) VALUES (?,?,?,?,?)')(
      path, schedule, plan.policy, plan.catalog, plan.temperature)
    const player = policyRegistry(db).league(dataset, plan.players, plan.teacher, plan.policy)
    db.prepare('INSERT INTO league_runs VALUES (?,?,?,?,?)').run(dataset, digest, plan.producer, Number(plan.rotate), Number(plan.smoke))
    db.prepare('INSERT INTO batches VALUES (?,?,?,?,?)').run(dataset, 1, games.length, LEAGUE.GAMES, archive.matches)
    const { fixtureIds, decisions } = writeLeagueGames(db, dataset, plan, games, player)
    writeComparisons(db, archive, fixtureIds, player)

    return { ...summary, decisions, reused: false }
  })
}
