import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import type { DeckDefinition } from '../../../src/game/decks/definition.ts'
import { composition } from '../diversity/pool.ts'
import { checkpoint } from '../selfplay/game.ts'
import { hash } from '../reinforcement/planGeneration.ts'
import { COMPACT_FILE } from '../reinforcement/replay.ts'
import { FILE } from '../reinforcement/preference/dataset/format.ts'
import { openSource } from '../reinforcement/preference/extraction/source.ts'
import { checkScope, EXPERIMENT, insert, storePath, transaction } from './database.ts'
import { decisionWriter } from './decisions.ts'
import { policyRegistry } from './policies.ts'
import { automaticWriter } from './automatic.ts'

const REPORT_EVERY = 128
type Source = Awaited<ReturnType<typeof openSource>>

function deckWriter(db: DatabaseSync) {
  const keys = new Map<number, number>()
  const byList = db.prepare('SELECT id FROM decklists WHERE digest=?')
  const addList = insert(db, 'INSERT INTO decklists(digest) VALUES (?)')
  const addCard = db.prepare('INSERT INTO deck_cards VALUES (?,?,?)')
  const byDeck = db.prepare('SELECT id FROM decks WHERE deck_key=? AND archetype=? AND hero=? AND faction=? AND list_id=?')
  const addDeck = insert(db, 'INSERT INTO decks VALUES (NULL,?,?,?,?,?)')

  return (roster: DeckDefinition[], index: number) => {
    const prior = keys.get(index)
    if (prior !== undefined) return prior

    const deck = roster[index]
    const digest = hash(composition(deck))
    const existing = byList.get(digest)
    const list = existing ? Number(existing.id) : addList(digest)
    if (!existing) {
      for (const { cardId, count } of deck.cards) addCard.run(list, cardId, count)
    }
    const fields = [deck.id, deck.strategyId ?? deck.id, deck.heroId, deck.faction, list]
    const id = Number(byDeck.get(...fields)?.id ?? addDeck(...fields))
    keys.set(index, id)

    return id
  }
}

export function fixtureWriter(db: DatabaseSync, dataset: number, roster: DeckDefinition[]) {
  const deck = deckWriter(db)
  const addFixture = insert(db, 'INSERT INTO fixtures VALUES (NULL,?,?,?,?)')
  const addSeat = db.prepare('INSERT INTO seats VALUES (?,?,?,?)')
  const addSplit = db.prepare('INSERT INTO partitions VALUES (?,?,?)')

  return (pair: number, { fixture, split }: Pick<Source['order'][number], 'fixture' | 'split'>, players: [number, number]) => {
    const id = addFixture(dataset, pair, fixture.seed, fixture.tier)
    addSplit.run(EXPERIMENT, id, split)
    addSeat.run(id, PLAYER_INDICES[0], deck(roster, fixture.a), players[0])
    addSeat.run(id, PLAYER_INDICES[1], deck(roster, fixture.b), players[1])

    return id
  }
}

// The extension schedule repeats the parent fixtures, while the blocks contain only the suffix.
function batches(source: Source, folder: string) {
  let offset = 0
  const first = (source.plan.extension?.start ?? 0) * PLAYER_INDICES.length
  const rows = source.identity.blocks.map(digest => {
    const batch = 'batch-' + offset
    const meta = JSON.parse(readFileSync(join(folder, batch, FILE.COMPLETE), 'utf8'))
    assert.equal(meta.files[COMPACT_FILE], digest)
    const row = { first_match: first + offset + 1, games: meta.count, file: batch + '/' + COMPACT_FILE, digest }
    offset += meta.count

    return row
  })
  assert.equal(offset, source.order.length)

  return rows
}

export function indexSource(db: DatabaseSync, folder: string, source: Source, log = console.log) {
  const { identity, plan, order } = source
  const path = storePath(folder)
  const blocks = batches(source, folder)
  const existing = db.prepare('SELECT id, folder FROM datasets WHERE schedule_hash=?').get(identity.schedule)
  if (existing) {
    assert.equal(existing.folder, path, 'Schedule already indexed from another folder')
    const stored = db.prepare('SELECT first_match,games,file,digest FROM batches WHERE dataset_id=? ORDER BY first_match')
    assert.deepEqual(stored.all(existing.id).map(r => ({ ...r })), blocks, 'Raw log changed after import')

    return { folder: path, games: order.length, reused: true }
  }

  return transaction(db, () => {
    checkScope(db, false)
    const dataset = insert(db, 'INSERT INTO datasets(folder,schedule_hash,policy_hash,catalog_hash,temperature) VALUES (?,?,?,?,?)')(
      path, identity.schedule, plan.policy, plan.catalog, plan.temperature)
    const player = policyRegistry(db).single(dataset, plan.policy)
    const addBatch = db.prepare('INSERT INTO batches VALUES (?,?,?,?,?)')
    for (const b of blocks) addBatch.run(dataset, b.first_match, b.games, b.file, b.digest)

    const fixtureAt = fixtureWriter(db, dataset, plan.roster)
    const addGame = insert(db, 'INSERT INTO matches(fixture_id,starter) VALUES (?,?)')
    const finish = db.prepare('UPDATE matches SET winner=?,reason=?,turns=?,state_hash=? WHERE id=?')
    const writeGame = decisionWriter(db)
    const automatic = automaticWriter(db)
    let decisions = 0
    assert.ok(order.length > 0 && order.length % PLAYER_INDICES.length === 0)

    for (let i = 0; i < order.length; i += PLAYER_INDICES.length) {
      const { fixture, matchId, split } = order[i]
      const id = fixtureAt((matchId - 1) / PLAYER_INDICES.length, order[i], [player, player])

      for (const start of PLAYER_INDICES) {
        const spec = order[i + start]
        assert.ok(spec.start === start && spec.fixture.seed === fixture.seed && spec.split === split)
        const game = addGame(id, start)
        const write = writeGame(game)
        try {
          const { match } = source.replay(spec, (state, entry, _next, row, candidates, probabilities) => {
            if (!row) {
              automatic(game, entry)
              return
            }
            assert.ok(candidates && probabilities)
            write(state, row, candidates, probabilities)
            decisions++
          })
          assert.ok(match.result && match.stateHash)
          finish.run(match.result.winner, match.result.reason, match.turns, match.stateHash, game)
        } catch (cause) {
          throw new Error(`Failed to index ${path}, match ${spec.matchId}, seed ${fixture.seed}`, { cause })
        }
      }
      const done = i + PLAYER_INDICES.length
      if (done % REPORT_EVERY === 0) log(new Date(), path, done, '/', order.length, decisions)
    }

    return { folder: path, games: order.length, decisions, reused: false }
  })
}

export async function importSelfplay(db: DatabaseSync, folder: string) {
  const actor = checkpoint(join(folder, FILE.POLICY))
  const source = await openSource(folder, { featureVersion: actor.model.featureVersion })
  assert.equal(actor.hash, source.plan.policy)

  return indexSource(db, folder, source)
}
