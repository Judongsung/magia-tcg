import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { applyBattleAction } from '../../../src/game/battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { setWorkshopHeroes, workshopHeroes } from '../../../src/game/heroes/registry.ts'
import type { HumanBattle } from '../../../src/storage/battle/human.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../ai-simulation/results/logs.ts'
import type { Member } from '../diversity/pool.ts'
import { SCHEDULE_FILE } from '../diversity/schedule.ts'
import { groupIndices, MAX_PER_SOURCE, policyActions } from './actions.ts'
import { MANIFEST } from './decisions.ts'
import { ENTITY_COLUMNS, entityInputs } from './entities.ts'
import { POLICY_COLUMNS, POLICY_VERSION } from './features.ts'

const [directory, dataset, human] = process.argv.slice(2)
if (!directory || !dataset) throw new Error('Expected output folder, policy dataset and optional human dataset')
const read = (folder: string, file: string) => JSON.parse(readFileSync(join(folder, file), 'utf8'))
type Label = [number, number, number, number, PlayerIndex, number[]]
type Visit = (state: BattleState, step: number, owner: PlayerIndex, action: BattleAction) => void

// Replay the exact frozen decision list. A feature mismatch aborts before any model is trained.
function writer(folder: string, retain: boolean) {
  const manifest = read(folder, MANIFEST)
  assert.equal(manifest.version, POLICY_VERSION)
  assert.deepEqual(manifest.columns, POLICY_COLUMNS)
  assert.equal(manifest.limit, MAX_PER_SOURCE)
  const pending = new Map<string, (run: (visit: Visit) => void) => void>()
  for (const split of Object.keys(manifest.splits)) {
    if (retain && split !== TRAINING_SPLIT.TRAIN) continue
    if (!manifest.splits[split].games) continue
    const name = retain ? 'human' : split
    const binary = readFileSync(join(folder, split + '.bin'))
    let offset = 0, game = 0, next = 0
    for (const line of readFileSync(join(folder, split + '.jsonl'), 'utf8').trim().split('\n')) {
      const { hash, labels }: { hash: string; labels: Label[] } = JSON.parse(line)
      const order = game++
      assert.ok(!pending.has(hash))
      pending.set(hash, run => {
        assert.equal(order, next++)
        let index = 0
        const records: string[] = []
        run((state, step, owner, action) => {
          if (step !== labels[index]?.[3]) return
          const { candidates, selected } = policyActions(state, owner, action, retain)
          assert.deepEqual([candidates.length, selected, state.turn, step, owner, groupIndices(candidates)], labels[index++])
          const { rows, entities } = entityInputs(state, owner, candidates)
          assert.ok(binary.subarray(offset, offset + rows.length).equals(new Uint8Array(rows.buffer)))
          offset += rows.length
          records.push(JSON.stringify(entities))
        })
        assert.equal(labels.length, index)
        if (next === game) assert.equal(offset, binary.length)
        appendFileSync(join(directory, name + '.jsonl'), records.join('\n') + '\n')
        pending.delete(hash)
      })
    }
    assert.equal(game, manifest.splits[split].games)
  }

  return { manifest, pending }
}

mkdirSync(directory)
const { manifest, pending } = writer(dataset, false)
for (const part of manifest.datasets ?? [dataset]) {
  const { source } = read(part, MANIFEST)
  const { pool }: { pool: Member[] } = read(source, SCHEDULE_FILE)
  const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))
  for await (const { match, actions } of recordedGames(source)) {
    const [a, b] = match.deckIds.map(id => decks.get(id))
    assert.ok(a && b && match.stateHash)
    const write = pending.get(match.stateHash)
    assert.ok(write)
    write(visit => replayMatch([a, b], match, actions, false, (s, e) => visit(s, e.step, e.owner, e.action)))
  }
  console.log(part, 'remaining', pending.size)
}
assert.equal(pending.size, 0)

if (human) {
  const table = writer(human, true)
  const { source } = table.manifest
  const records = new Map<string, HumanBattle>()
  for (const file of readdirSync(source).filter(f => f.endsWith('.json'))) {
    const record: HumanBattle = read(source, file)
    records.set(record.finalHash, record)
  }
  const previous = workshopHeroes()
  try {
    for (const [hash, write] of table.pending) {
      const record = records.get(hash)!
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
}
writeFileSync(join(directory, MANIFEST), JSON.stringify({ dataset, human, columns: ENTITY_COLUMNS }))
