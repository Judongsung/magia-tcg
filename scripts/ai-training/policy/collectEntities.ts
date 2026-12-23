import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { CHOICE_KIND } from '../../../src/constants/battle/input.ts'
import { officialCards, officialHeroes } from '../../../src/catalog/index.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { setWorkshopHeroes, workshopHeroes } from '../../../src/game/heroes/registry.ts'
import type { HumanBattle } from '../../../src/storage/battle/human.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../ai-simulation/results/logs.ts'
import type { Member } from '../diversity/pool.ts'
import { SCHEDULE_FILE } from '../diversity/schedule.ts'
import { groupIndices, MAX_PER_SOURCE, policyActions } from './actions.ts'
import { MANIFEST } from './decisions.ts'
import { ATTACK_COLUMNS, ENTITY_COLUMNS, RELATION_COLUMNS, entityInputs } from './entities.ts'
import { ATTACK_EDGE_TYPES, STATE_EDGE_TYPES, EDGE_TYPES, EDGES_OPTION, RELATION_OPTION } from './relations.ts'
import { DEFINITION_FILE, definitionIndex, definitionTable } from './definitions.ts'
import { encodeCandidates, POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { consequences, OBJECT_COLUMNS, RESOURCE_COLUMNS } from './consequences.ts'
import { sampleWorld } from './rollout.ts'
import { deriveSeed } from './seeds.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { observe, STATE_VERSION, stateDictionary, stateRows } from './observation.ts'
import { E12_EDGE_TYPES, OBJECT_EDGE_TYPES, SPATIAL_EDGE_TYPES } from './spatial.ts'
import { objectTable } from './objects/templates.ts'
import { immediateLosses } from './immediateLoss.ts'

const ATTACK_OPTION = '--attack-relations'
const CONSEQUENCE_OPTION = '--consequences'
const DEFINITION_OPTION = '--definitions'
const SPATIAL_OPTION = '--relative-position'
const LOSS_OPTION = '--immediate-losses'
const OBJECT_OPTION = '--objects'
const E12_OPTION = '--e12'
const ID_OPTION = '--literal-ids'
const PAIR_OPTION = '--paired'
const LITERAL_FILE = 'definitions-literal.json'
const POLICY_DIRECTORY = 'policy'
const HUMAN = 'human'
const SCHEMA_OPTION = '--schema-from='
const options = [RELATION_OPTION, EDGES_OPTION, ATTACK_OPTION, CONSEQUENCE_OPTION, DEFINITION_OPTION, SPATIAL_OPTION, LOSS_OPTION,
  OBJECT_OPTION, ID_OPTION, PAIR_OPTION, E12_OPTION]
const [directory, dataset, human] = process.argv.slice(2).filter(arg => !options.includes(arg) && !arg.startsWith(SCHEMA_OPTION))
const schema = process.argv.slice(2).find(arg => arg.startsWith(SCHEMA_OPTION))?.slice(SCHEMA_OPTION.length)
const e12 = process.argv.includes(E12_OPTION)
const objects = e12 || process.argv.includes(OBJECT_OPTION)
const literalIds = process.argv.includes(ID_OPTION)
const paired = process.argv.includes(PAIR_OPTION)
if (paired && (!objects || literalIds)) throw new Error('--paired requires --objects without --literal-ids')
if (literalIds && !objects) throw new Error('--literal-ids requires --objects')
const withDefinitions = objects || process.argv.includes(DEFINITION_OPTION)
const spatial = objects || process.argv.includes(SPATIAL_OPTION)
const labelLosses = process.argv.includes(LOSS_OPTION)
const POSITION = POLICY_COLUMNS.indexOf('position')
const attacks = withDefinitions || process.argv.includes(ATTACK_OPTION)
const withEdges = attacks || process.argv.includes(EDGES_OPTION)
const columns = attacks ? ATTACK_COLUMNS : withEdges || process.argv.includes(RELATION_OPTION) ? RELATION_COLUMNS : ENTITY_COLUMNS
if (!directory || !dataset) throw new Error('Expected output folder, policy dataset and optional human dataset')
const outcomes = process.argv.includes(CONSEQUENCE_OPTION) ? join(directory, 'outcomes') : undefined
if ((spatial || labelLosses) && !withDefinitions) throw new Error('Relative positions and defeat labels require --definitions')
if (paired && human) throw new Error('Paired training requires an AI-only dataset')
// Export a separate policy dataset so the original E9 features and labels remain reproducible.
const derived = spatial || labelLosses ? join(directory, POLICY_DIRECTORY) : undefined
const derivedHuman = human && derived ? join(directory, HUMAN) : undefined
const read = (folder: string, file: string) => JSON.parse(readFileSync(join(folder, file), 'utf8'))
type Label = [number, number, number, number, PlayerIndex, number[]]
type Visit = (state: BattleState, step: number, owner: PlayerIndex, action: BattleAction) => void
type TransitionGame = { hash: string; steps: Record<number, { indices: number[] }> }

const recordings = new Map<string, HumanBattle>()
if (human) {
  const { source, splits, skipped = [] } = read(human, MANIFEST)
  if (!splits[TRAINING_SPLIT.TRAIN]?.games) throw new Error('Missing human training games')
  const excluded = new Set(skipped.map(({ file }: { file: string }) => file))
  for (const file of readdirSync(source).filter(f => f.endsWith('.json') && !excluded.has(f)).sort()) {
    const record: HumanBattle = read(source, file)
    if (!recordings.has(record.finalHash)) recordings.set(record.finalHash, record)
  }
}

function collectDefinitions() {
  const cards = new Map(officialCards.map(card => [card.id, card]))
  const heroes = new Map(officialHeroes.map(hero => [hero.id, hero]))
  if (human) {
    for (const split of derivedHuman ? [TRAINING_SPLIT.TRAIN] : Object.values(TRAINING_SPLIT)) {
      if (!read(human, MANIFEST).splits[split]?.games) continue
      for (const line of readFileSync(join(human, split + '.jsonl'), 'utf8').trim().split('\n')) {
        const { hash } = JSON.parse(line)
        const record = recordings.get(hash)
        assert.ok(record, 'Missing recorded human battle ' + hash)
        for (const card of record.initial.customCards ?? []) cards.set(card.id, card)
        for (const hero of record.customHeroes) heroes.set(hero.id, hero)
      }
    }
  }

  return objects ? objectTable(cards.values(), heroes.values(), literalIds) : definitionTable(cards.values(), heroes.values())
}

const definitions = withDefinitions ? collectDefinitions() : undefined
// Both policies point at the same ordered instance and choice indices.
const alternate = paired ? objectTable(officialCards, officialHeroes, true) : undefined
if (alternate && definitions) {
  const layout = (table: typeof definitions) => [...table.records, ...table.options ?? []]
    .map(({ features: _features, ...entry }) => entry)
  assert.deepEqual(layout(alternate), layout(definitions))
}
const catalog = definitions && definitionIndex(definitions)
const dictionary = catalog && stateDictionary(undefined, spatial, objects, e12)
const objectTypes = e12 ? E12_EDGE_TYPES : OBJECT_EDGE_TYPES
const edgeTypes = objects ? objectTypes : spatial ? SPATIAL_EDGE_TYPES : definitions ? STATE_EDGE_TYPES : attacks ? ATTACK_EDGE_TYPES : withEdges ? EDGE_TYPES : undefined
const serialized = definitions && JSON.stringify(definitions)
const definitionHash = serialized && createHash('sha256').update(serialized).digest('hex')

// A new shard must preserve the column addresses of earlier shards. Let the
// collector keep assigning new addresses, including both sides of a new path.
if (schema !== undefined) {
  assert.ok(schema && dictionary, 'A previous entity folder and state inputs are required')
  const previous = read(schema, MANIFEST)
  assert.equal(previous.definitionHash, definitionHash)
  assert.deepEqual(previous.columns, columns)
  assert.deepEqual(previous.edgeTypes, edgeTypes)
  assert.equal(previous.observation.version, STATE_VERSION)
  const names: string[] = previous.observation.columns
  assert.ok(Array.isArray(names))
  for (const [index, name] of names.entries()) {
    assert.equal(typeof name, 'string')
    assert.equal(dictionary.index(name), index, 'Duplicate column in previous schema')
  }
}

// Replay the exact frozen decision list. A feature mismatch aborts before any model is trained.
function writer(folder: string, retain: boolean, destination?: string) {
  const manifest = read(folder, MANIFEST)
  assert.equal(manifest.version, POLICY_VERSION)
  assert.deepEqual(manifest.columns, POLICY_COLUMNS)
  assert.equal(manifest.limit, MAX_PER_SOURCE)
  const pending = new Map<string, (run: (visit: Visit) => void, startingPlayer?: PlayerIndex) => void>()
  for (const split of Object.keys(manifest.splits)) {
    if (retain && (!catalog || destination) && split !== TRAINING_SPLIT.TRAIN) continue
    if (!manifest.splits[split].games) continue
    const name = retain ? split === TRAINING_SPLIT.TRAIN ? HUMAN : HUMAN + '.' + split : split
    const withLosses = labelLosses && !retain && split === TRAINING_SPLIT.TRAIN
    const binary = readFileSync(join(folder, split + '.bin'))
    if (destination && !retain && manifest.transitions) {
      const file = split + '.transitions.jsonl'
      copyFileSync(join(folder, file), join(destination, file))
    }
    const transitions: TransitionGame[] | undefined = outcomes && !retain && split === TRAINING_SPLIT.TRAIN
      ? readFileSync(join(folder, split + '.transitions.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
      : undefined
    let offset = 0, game = 0, next = 0
    for (const line of readFileSync(join(folder, split + '.jsonl'), 'utf8').trim().split('\n')) {
      const { hash, labels, seed }: { hash: string; labels: Label[]; seed: number } = JSON.parse(line)
      const order = game++
      assert.ok(!pending.has(hash))
      pending.set(hash, (run, startingPlayer) => {
        assert.equal(order, next++)
        const original = transitions?.[order]
        if (transitions) assert.equal(original?.hash, hash)
        const steps: Record<number, { indices: number[]; results: ReturnType<typeof consequences> }> = {}
        const losses: Record<number, ReturnType<typeof immediateLosses>> = {}
        const start = offset
        let index = 0
        const records: string[] = []
        const observed: string[] = []
        run((state, step, owner, action) => {
          if (step !== labels[index]?.[3]) return
          const { candidates, selected } = policyActions(state, owner, action, retain)
          assert.deepEqual([candidates.length, selected, state.turn, step, owner, groupIndices(candidates)], labels[index++])
          const { rows, entities, snapshot } = entityInputs(state, owner, candidates, columns, withEdges, catalog, dictionary)
          if (spatial) {
            for (let i = offset + POSITION; i < offset + rows.length; i += POLICY_COLUMNS.length) binary[i] = 0
          }
          if (withLosses) {
            const mask = immediateLosses(state, owner, candidates)
            if (mask.defeated.length && mask.alternatives.length) losses[step] = mask
          }
          const previous = binary.subarray(offset, offset + rows.length)
          if (objects && !previous.equals(new Uint8Array(rows.buffer))) {
            // Old recordings omitted string-valued discovery choices. Verify the exact old
            // representation before migrating those rows; all other mismatches still abort.
            const legacy = candidates.map(candidate => {
              const displays = new Map(candidate.displays)
              for (const [key, display] of displays) {
                if (display?.kind === CHOICE_KIND.CARD && !display.multiple && !display.cardId) displays.delete(key)
              }
              return { ...candidate, displays }
            })
            const old = encodeCandidates(state, owner, legacy)
            for (let i = POSITION; i < old.length; i += POLICY_COLUMNS.length) old[i] = 0
            assert.ok(previous.equals(new Uint8Array(old.buffer)), 'Unexpected change to recorded inputs')
            previous.set(rows)
          }
          assert.ok(previous.equals(new Uint8Array(rows.buffer)))
          offset += rows.length
          records.push(JSON.stringify(entities))
          if (dictionary && snapshot) {
            const next = applyBattleAction(state, owner, action)
            const after = observe(planningPosition(next, owner).view, owner, entities.zones, dictionary)
            observed.push(JSON.stringify({ step, selected, state: stateRows(after, snapshot) }))
          }
          const alternative = original?.steps[step]
          if (alternative) {
            assert.ok(startingPlayer !== undefined)
            const { indices } = alternative
            const world = sampleWorld(state, deriveSeed(seed, startingPlayer, step))
            const results = consequences(world, owner, indices.map(i => candidates[i].action), entities.zones, dictionary, snapshot)
            steps[step] = { indices, results }
          }
        })
        assert.equal(labels.length, index)
        if (next === game) assert.equal(offset, binary.length)
        if (destination) {
          const record = withLosses
            ? JSON.stringify({ ...JSON.parse(line), immediateLosses: losses }) : line
          appendFileSync(join(destination, split + '.bin'), binary.subarray(start, offset))
          appendFileSync(join(destination, split + '.jsonl'), record + '\n')
        }
        appendFileSync(join(directory, name + '.jsonl'), records.join('\n') + '\n')
        if (dictionary) appendFileSync(join(directory, name + '.observed.jsonl'), observed.join('\n') + '\n')
        if (original && outcomes) {
          assert.deepEqual(Object.keys(steps), Object.keys(original.steps))
          appendFileSync(join(outcomes, name + '.jsonl'), JSON.stringify({ hash, steps }) + '\n')
        }
        pending.delete(hash)
      })
    }
    assert.equal(game, manifest.splits[split].games)
    if (transitions) assert.equal(transitions.length, game)
  }

  return { manifest, pending }
}

mkdirSync(directory)
if (derived) mkdirSync(derived)
if (derivedHuman) mkdirSync(derivedHuman)
if (outcomes) mkdirSync(outcomes)
const { manifest, pending } = writer(dataset, false, derived)
for (const part of manifest.datasets ?? [dataset]) {
  const sources = read(part, MANIFEST).source
  const [source, ...batches] = Array.isArray(sources) ? sources : [sources]
  const { pool }: { pool: Member[] } = read(source, SCHEDULE_FILE)
  const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))
  async function* games() {
    yield* recordedGames(source)
    for (const pairs of batches) {
      const files = readdirSync(pairs).filter(file => /^\d+\.json$/.test(file))
      files.sort((a, b) => Number.parseInt(a) - Number.parseInt(b))
      for (const file of files) yield* read(pairs, file) as { match: MatchRecord; actions: ActionRecord[] }[]
    }
  }
  for await (const { match, actions } of games()) {
    const [a, b] = match.deckIds.map(id => decks.get(id))
    assert.ok(a && b && match.stateHash)
    const write = pending.get(match.stateHash)
    assert.ok(write)
    write(visit => replayMatch([a, b], match, actions, false, (s, e) => visit(s, e.step, e.owner, e.action)), match.startingPlayer)
  }
  console.log(part, 'remaining', pending.size)
}
assert.equal(pending.size, 0)

if (human) {
  const table = writer(human, true, derivedHuman)
  const previous = workshopHeroes()
  try {
    for (const [hash, write] of table.pending) {
      const record = recordings.get(hash)!
      assert.ok(record, 'Missing recorded human battle ' + hash)
      setWorkshopHeroes(record.customHeroes)
      write(visit => {
        let state = record.initial
        for (const [i, { owner, action }] of record.inputs.entries()) {
          visit(state, i + 1, owner, action)
          state = applyBattleAction(state, owner, action)
        }
      })
    }
  } finally {
    setWorkshopHeroes(previous)
  }
  assert.equal(table.pending.size, 0)
  if (derivedHuman) {
    const { source, version, columns, limit, catalogHash, splits, skipped } = table.manifest
    const train = splits[TRAINING_SPLIT.TRAIN]
    writeFileSync(join(derivedHuman, MANIFEST), JSON.stringify({
      source, version, columns, limit, catalogHash, skipped, original: human, games: train.games,
      splits: { [TRAINING_SPLIT.TRAIN]: train },
    }))
  }
}
const observation = dictionary && { version: STATE_VERSION, columns: dictionary.columns }
if (serialized) writeFileSync(join(directory, DEFINITION_FILE), serialized)
const literalTable = alternate && JSON.stringify(alternate)
if (literalTable) writeFileSync(join(directory, LITERAL_FILE), literalTable)
if (derived) writeFileSync(join(derived, MANIFEST), JSON.stringify({ ...manifest, immediateLosses: labelLosses }))
writeFileSync(join(directory, MANIFEST), JSON.stringify({ dataset: derived ?? dataset, human: derivedHuman ?? human, columns, edgeTypes, observation,
  pairedDefinitions: literalTable && { file: LITERAL_FILE, sha256: createHash('sha256').update(literalTable).digest('hex') },
  definitions: definitions && DEFINITION_FILE, definitionHash }))
if (outcomes) writeFileSync(join(outcomes, MANIFEST), JSON.stringify({
  dataset: derived ?? dataset, entityFolder: directory, resourceColumns: RESOURCE_COLUMNS, objectColumns: OBJECT_COLUMNS, observation,
}))
