// Inventory an existing packed imitation split. No inference, winner or future moves are needed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { closeSync, createReadStream, existsSync, openSync, readFileSync, readdirSync, readSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { TRAINING_SPLIT } from '../../../../../src/constants/ai/learning.ts'
import { BATTLE_ACTION, HERO_TARGET, PLAYER_INDICES } from '../../../../../src/constants/battle/rules.ts'
import { catalogHash } from '../../../../../src/storage/battle/human.ts'
import { recordedGames } from '../../../../ai-simulation/results/logs.ts'
import type { ActionRecord, MatchRecord } from '../../../../ai-simulation/matches/match.ts'
import type { Member } from '../../../diversity/pool.ts'
import { MAX_PER_SOURCE } from '../../../policy/actions.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from '../../../policy/features.ts'
import { FILE, newDirectory, save } from '../dataset/format.ts'
import { decisionStratum, distribution, ROLE } from './strata.ts'
import archetypes from './archetypes.json' with { type: 'json' }

const PACK = 'policy'
const HASHES = 'input-hashes.json'
const PAIRS = 'pairs'
const OUTPUT = 'decisions.jsonl'
const { TRAIN, VALIDATION, TEST } = TRAINING_SPLIT
const [folder, out, ...sources] = process.argv.slice(2)
if (!folder || !out || !sources.length) throw new Error('Expected <combined> <new-output> <recording folders...>')

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const pack = join(folder, PACK)
const manifest = read(join(pack, FILE.MANIFEST))
const expected = read(join(folder, HASHES)).dataHashes[TRAIN]
const catalog = await catalogHash()
const groups = new Map<string, string>()
for (const [group, strategies] of Object.entries(archetypes)) for (const strategy of strategies) {
  assert.ok(!groups.has(strategy), 'Duplicate strategy ' + strategy)
  groups.set(strategy, group)
}
assert.equal(manifest.version, POLICY_VERSION)
assert.equal(manifest.limit, MAX_PER_SOURCE)
assert.deepEqual(manifest.columns, POLICY_COLUMNS)

type Game = { match: MatchRecord; actions: ActionRecord[] }
type Label = [number, number, number, number, number, number[]]

async function* games(path: string): AsyncGenerator<Game> {
  const dir = join(path, PAIRS)
  if (!existsSync(dir)) {
    yield* recordedGames(path)
    return
  }

  for (const name of readdirSync(dir)) {
    if (/^\d+\.json$/.test(name)) yield* read(join(dir, name))
  }
}

async function registry() {
  const held = new Set<number>()
  for (const split of [VALIDATION, TEST]) {
    const lines = createReadStream(join(pack, split + '.jsonl'))
    for await (const line of createInterface({ input: lines, crlfDelay: Infinity })) held.add(JSON.parse(line).seed)
  }
  const registry = new Map<string, { source: number; match: MatchRecord; seats: ReturnType<typeof seat>[]; moves: string[] }>()

  function seat({ deck, parent }: Member) {
    const strategy = deck.strategyId ?? deck.id

    return { id: deck.id, parent: parent ?? deck.id, strategy, arch: groups.get(strategy) ?? strategy }
  }

  for (const [source, path] of sources.entries()) {
    const schedule = read(join(path, FILE.SCHEDULE))
    assert.equal(schedule.catalog, catalog, 'Unexpected card catalog in ' + path)
    const roster = new Map((schedule.pool as Member[]).map(member => [member.deck.id, member]))
    for await (const { match, actions } of games(path)) {
      if (held.has(match.seed)) continue
      assert.ok(match.stateHash && !match.error && !registry.has(match.stateHash), 'Invalid or duplicate source match')
      assert.equal(actions.length, match.actionCount)
      const seats = match.deckIds.map(id => {
        const member = roster.get(id)
        assert.ok(member, 'Missing deck ' + id)

        return seat(member)
      })
      const moves = actions.map(({ action, owner, turn, step, matchId }, i) => {
        assert.ok(matchId === match.matchId && step === i + 1)
        const face = action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET

        return [owner, turn, action.type, face].join('/')
      })
      registry.set(match.stateHash, { source, match, seats, moves })
    }
  }

  return registry
}

const index = await registry()
const width = POLICY_COLUMNS.length
const data = join(pack, TRAIN + '.bin')
const labels = createReadStream(join(pack, TRAIN + '.jsonl'))
const bytes = createHash('sha256')
const links = createHash('sha256')
const starts = new Map<number, { players: Set<number>; deckIds: MatchRecord['deckIds'] }>()
const counts = { games: 0, decisions: 0, candidates: 0 }
const { all, pool, excluded, add } = distribution()
newDirectory(out)
const input = openSync(data, 'r')
const output = openSync(join(out, OUTPUT), 'wx')
labels.on('data', chunk => { links.update(chunk) })
try {
  for await (const line of createInterface({ input: labels, crlfDelay: Infinity })) {
    const { seed, hash, labels: records }: { seed: number; hash: string; labels: Label[] } = JSON.parse(line)
    const game = index.get(hash)
    assert.ok(game && game.match.seed === seed, 'Missing, repeated or held-out match ' + hash)
    index.delete(hash)
    const { source, match: { matchId, startingPlayer: starter }, seats, moves } = game
    const pair = starts.get(seed) ?? { players: new Set<number>(), deckIds: game.match.deckIds }
    assert.deepEqual(pair.deckIds, game.match.deckIds, 'Unpaired decks for seed ' + seed)
    assert.ok(PLAYER_INDICES.includes(starter) && !pair.players.has(starter), 'Invalid or repeated start ' + seed)
    pair.players.add(starter)
    starts.set(seed, pair)
    const total = records.reduce((sum, l) => sum + l[0], 0)
    const buf = Buffer.allocUnsafe(total * width)
    let offset = 0
    while (offset < buf.length) {
      const n = readSync(input, buf, offset, buf.length - offset, null)
      assert.ok(n > 0, 'Incomplete policy input for ' + hash)
      offset += n
    }
    bytes.update(buf)

    let cursor = 0, previous = 0
    const decisions = records.map(([cnt, choice, turn, step, owner, origins]) => {
      assert.ok(Number.isSafeInteger(cnt) && Number.isSafeInteger(choice) && cnt >= 2 &&
        choice >= 0 && choice < cnt && step > previous && origins.length === cnt)
      const selected = new Int8Array(buf.buffer, buf.byteOffset + (cursor + choice) * width, width)
      const tags = decisionStratum(selected, turn, owner === starter)
      assert.equal(moves[step - 1], [owner, turn, tags.action, tags.role === ROLE.FACE].join('/'))
      const sizes = new Map<number, number>()
      for (const id of origins) sizes.set(id, (sizes.get(id) ?? 0) + 1)
      const atLimit = [...sizes.values()].some(n => n >= MAX_PER_SOURCE)
      add({ ...tags, atLimit }, seats[owner].arch)
      cursor += cnt
      previous = step

      return { step, turn, owner, choice, cnt, atLimit, ...tags }
    })
    counts.games++
    counts.decisions += decisions.length
    counts.candidates += total
    writeFileSync(output, JSON.stringify({ hash, source, matchId, seed, starter, seats, decisions }) + '\n')
  }
} finally {
  closeSync(input)
  closeSync(output)
}
const hashes = { candidates: bytes.digest('hex'), labels: links.digest('hex') }
assert.deepEqual(hashes, expected)
assert.equal(counts.candidates * width, statSync(data).size)
for (const field of Object.keys(counts) as (keyof typeof counts)[]) assert.equal(counts[field], manifest.splits[TRAIN][field])
assert.ok([...starts.values()].every(pair => pair.players.size === PLAYER_INDICES.length), 'Missing paired start')
const summary = { catalog, hashes, seedCount: starts.size, ...counts }
save(out, FILE.MANIFEST, JSON.stringify({ ...summary, all, pool, excluded }, null, 2))
console.log(summary)
