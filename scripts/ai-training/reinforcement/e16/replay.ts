import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../../src/constants/ai/learning.ts'
import { shuffle } from '../../../../src/game/battle/random.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import type { BattleDecks } from '../../../../src/game/decks/definition.ts'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../../ai-simulation/results/logs.ts'
import type { Member } from '../../diversity/pool.ts'
import { splitForSeed } from '../../extract.ts'
import type { Model } from '../../model.ts'
import { groupIndices, MAX_PER_SOURCE, policyActions, type Candidate } from '../../policy/actions.ts'
import { entityInputs, entityOptions } from '../../policy/entities.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from '../../policy/features.ts'
import { hash } from '../planGeneration.ts'

const PILOT_SEED = 62031
// Proportional allocation of 128 paired seeds from 600, 1800 and 1400 training fixtures.
const SOURCES = [
  { folder: 'e8-f717c3c/recordings', quota: 20 },
  { folder: 'e10-df70141', quota: 61, paired: true },
  { folder: 'e12-diverse/recordings', quota: 47 },
]
const COMBINED = 'e12-diverse/combined'
const { TRAIN, VALIDATION } = TRAINING_SPLIT
type Label = [number, number, number, number, PlayerIndex, number[]]
type Labels = { hash: string; seed: number; labels: Label[]
  immediateLosses?: Record<number, { defeated: number[]; alternatives: number[] }> }
type Log = { match: MatchRecord; actions: ActionRecord[] }
type Fixture = { seed: number; deckIds?: string[]; base?: string[]; split?: string }
type Game = Log & { decks: BattleDecks; record: Labels; families: string[]; split: string }
type Visitor = (state: BattleState, owner: PlayerIndex, candidates: Candidate[], label: Label) => void

function read(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function replay(game: Game, visit: Visitor) {
  const { decks, record, match, actions } = game
  let index = 0
  replayMatch(decks, match, actions, false, (state, entry) => {
    const { owner, step, action } = entry
    const label = record.labels[index]
    if (step !== label?.[3]) return
    const { candidates, selected } = policyActions(state, owner, action)
    assert.ok(selected >= 0 && candidates.length > 1)
    assert.deepEqual([candidates.length, selected, state.turn, step, owner, groupIndices(candidates)], label)
    // No teacher information may change the inference-time ordering, including sampled choices.
    assert.deepEqual(candidates, policyActions(state, owner).candidates)
    visit(state, owner, candidates, label)
    index++
  })
  assert.equal(index, record.labels.length)
}

// Prefer underrepresented parent decks. Shuffle before resolving ties and keep both starting seats.
function sample(pairs: Game[][], quota: number, rng: { randomState: number }) {
  shuffle(rng, pairs)
  const counts = new Map<string, number>()
  const count = (id: string) => counts.get(id) ?? 0
  const cost = ([game]: Game[]) => game.families.reduce((n, id) => n + count(id), 0)
  const selected: Game[][] = []
  while (selected.length < quota) {
    const pair = pairs.reduce((best, item) => cost(item) < cost(best) ? item : best)
    pairs.splice(pairs.indexOf(pair), 1)
    for (const id of pair[0].families) counts.set(id, count(id) + 1)
    selected.push(pair)
  }

  return selected
}

export async function pilot(root: string, base: string, includeRemaining = false) {
  const catalog = await catalogHash()
  const model: Model = read(base)
  const spec = model.context?.entities
  const folder = join(root, COMBINED)
  const schema = read(join(folder, 'manifest.json'))
  const manifest = read(join(folder, 'policy/manifest.json'))
  const { dataHashes } = read(join(folder, 'input-hashes.json'))
  assert.ok(spec?.definitions && spec.observation && spec.relations)
  assert.equal(manifest.version, POLICY_VERSION)
  assert.equal(manifest.limit, MAX_PER_SOURCE)
  assert.deepEqual(manifest.columns, POLICY_COLUMNS)
  assert.deepEqual(model.columns, POLICY_COLUMNS)
  assert.deepEqual(spec.columns, schema.columns)
  assert.deepEqual(spec.relations.types, schema.edgeTypes)
  assert.deepEqual(spec.observation.columns, schema.observation.columns)
  assert.equal(spec.observation.version, schema.observation.version)
  const definitions = join(folder, schema.definitions)
  assert.equal(hash(readFileSync(definitions)), schema.definitionHash)
  assert.deepEqual({ ...spec.definitions, weights: undefined }, { ...read(definitions), weights: undefined })

  const records = new Map<string, Labels>()
  for (const split of Object.values(TRAINING_SPLIT)) {
    const bytes = readFileSync(join(folder, 'policy', split + '.jsonl'))
    assert.equal(hash(bytes), dataHashes[split].labels)
    const lines = bytes.toString().trim().split('\n')
    assert.equal(lines.length, manifest.splits[split].games)
    let decisions = 0, candidates = 0
    for (const line of lines) {
      const record: Labels = JSON.parse(line)
      assert.equal(splitForSeed(record.seed), split)
      assert.ok(!records.has(record.hash))
      records.set(record.hash, record)
      decisions += record.labels.length
      for (const [count] of record.labels) candidates += count
    }
    assert.equal(decisions, manifest.splits[split].decisions)
    assert.equal(candidates, manifest.splits[split].candidates)
  }
  const rng = { randomState: PILOT_SEED }
  const training: Game[][] = []
  const validation: Game[] = []
  const rest: Game[][] = []
  const test: Game[] = []
  const seeds = new Set<number>()
  for (const source of SOURCES) {
    const dir = join(root, source.folder)
    const { pool, schedule, catalog: version }: { pool: Member[]; schedule: Fixture[]; catalog: string } = read(join(dir, 'schedule.json'))
    assert.equal(version, catalog)
    const members = new Map(pool.map(m => [m.deck.id, m]))
    const pairs: Game[][] = []
    const logs = recordedGames(dir)
    for (const [i, fixture] of schedule.entries()) {
      const { seed } = fixture
      assert.ok(!seeds.has(seed))
      seeds.add(seed)
      const split = splitForSeed(seed)
      if (fixture.split) assert.equal(fixture.split, split)
      const ids = fixture.deckIds ?? fixture.base!
      const [left, right] = ids.map(id => members.get(id)!)
      const decks: BattleDecks = [left.deck, right.deck]
      const families = [left, right].map(m => m.parent ?? m.deck.id)
      const entries: Log[] = source.paired ? read(join(dir, 'pairs', i + '.json'))
        : [(await logs.next()).value!, (await logs.next()).value!]
      assert.equal(entries.length, 2)
      const pair = entries.map(({ match, actions }, starter) => {
        assert.equal(match.seed, seed)
        assert.equal(match.startingPlayer, starter)
        assert.deepEqual(match.deckIds, ids)
        const record = records.get(match.stateHash!)!
        assert.equal(record.seed, seed)
        records.delete(record.hash)

        return { match, actions, decks, families, split, record }
      })
      if (split === TRAIN) pairs.push(pair)
      if (split === VALIDATION) validation.push(...pair)
      if (split === TRAINING_SPLIT.TEST) test.push(...pair)
    }
    if (!source.paired) assert.ok((await logs.next()).done)
    training.push(...sample(pairs, source.quota, rng))
    if (includeRemaining) rest.push(...pairs)
  }
  assert.equal(records.size, 0)
  shuffle(rng, training)
  if (includeRemaining) shuffle(rng, rest)
  const games = [...training.flat(), ...rest.flat(), ...validation, ...(includeRemaining ? test : [])]
  const plan = games.map(({ split, match, families, record, actions }) => ({
    split, families, seed: match.seed, starter: match.startingPlayer, hash: match.stateHash,
    decisions: record.labels.length, source: hash(JSON.stringify([match, actions, record])),
  }))

  return { games, model, plan: { seed: PILOT_SEED, catalog, policy: hash(readFileSync(base)), games: plan } }
}

export async function send(data: unknown) {
  if (!process.stdout.write(JSON.stringify(data) + '\n')) await once(process.stdout, 'drain')
}

if (import.meta.main) {
  const [root, base, start = '0', end] = process.argv.slice(2)
  const { model, games, plan } = await pilot(root, base)
  const options = entityOptions(model.context!.entities)
  await send(plan)
  for (const game of games.slice(Number(start), end ? Number(end) : undefined)) {
    await send(encodedInputs(game, options))
  }
}

export function encodedInputs(game: Game, options: ReturnType<typeof entityOptions>) {
  const rows: object[] = []
  replay(game, (state, owner, candidates, label) => {
    const input = entityInputs(state, owner, candidates, ...options)
    const [, selected, , step] = label
    rows.push({ rows: Array.from(input.rows), entities: input.entities, step, selected,
      comparisons: game.record.immediateLosses?.[step], order: hash(JSON.stringify(candidates.map(c => c.action))) })
  })
  return { hash: game.match.stateHash, rows }
}
