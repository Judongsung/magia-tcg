import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { applyBattleAction } from '../../../../src/game/battle/index.ts'
import { catalogHash } from '../../../../src/storage/battle/human.ts'
import { policyActions } from '../../policy/actions.ts'
import { policyScorer } from '../../policy/strategy.ts'
import { hash } from '../planGeneration.ts'
import { trainedEntities } from '../sampling.ts'
import { positionKey, rootIndices, turnWorld } from './branches.ts'
import type { Position } from './positions.ts'
import type { TurnResult } from './simulate.ts'
import type { Model } from '../../model.ts'

const [directory] = process.argv.slice(2)
const file = (name: string) => join(directory, name)
const bytes = (name: string) => readFileSync(file(name))
const manifest = JSON.parse(bytes('schedule.json').toString())
const complete = JSON.parse(bytes('complete.json').toString())
const model: Model = JSON.parse(bytes('policy.json').toString())
const positions: Position[] = JSON.parse(bytes('positions.json').toString())
const score = policyScorer(model)
const unknown = new Set<string>()
const width = model.context!.entities!.observation!.columns.length
const results: (TurnResult & { id: number })[] = bytes('turns.jsonl').toString().trim().split('\n').map(s => JSON.parse(s))
assert.equal(hash(bytes('schedule.json')), complete.schedule)
assert.equal(hash(bytes('policy.json')), manifest.policy)
assert.equal(hash(bytes('positions.json')), manifest.roots)
assert.equal(hash(bytes('turns.jsonl')), complete.turns)
assert.equal(await catalogHash(), manifest.catalog)
assert.equal(positions.length, manifest.positions)
assert.equal(results.length, positions.length)

function checked(position: Position, result: TurnResult) {
  const { turn, owner, paths, proposed, merged } = result
  assert.equal(position.state.turn, turn)
  assert.equal(position.state.active, owner)
  const { candidates } = policyActions(position.state, owner)
  assert.deepEqual(proposed, rootIndices(candidates, score(position.state, owner, candidates).scores))
  assert.deepEqual([...paths, ...merged].map(p => p.index).sort(), proposed.slice().sort())
  const endKeys = paths.map(p => p.runs.map(r => r.end).join('/'))
  assert.equal(new Set(endKeys).size, endKeys.length)
  for (const p of merged) assert(endKeys.includes(p.ends.join('/')))

  return paths.map(path => {
    assert.equal(path.runs.length, manifest.worlds)
    const runs = path.runs.map((run, w) => {
      let s = turnWorld(position, w)
      const decisions = []
      for (const [i, move] of run.moves.entries()) {
        assert.equal(s.turn, turn)
        assert.equal(move.owner, decisionOwner(s))
        const { candidates, selected } = policyActions(s, move.owner, move.action)
        assert(selected >= 0)
        assert.deepEqual(move.action, candidates[selected].action)
        if (!i) assert.equal(selected, path.index)
        if (candidates.length > 1) {
          const { scores, entities, rows } = score(s, move.owner, candidates)
          if (i) assert.equal(selected, scores.indexOf(Math.max(...scores)), 'Turn continuation differs from policy')
          if (move.owner === owner) {
            decisions.push({ selected, scores, rows: Array.from(rows), entities: trainedEntities(entities!, width, unknown) })
          }
        }
        s = applyBattleAction(s, move.owner, move.action)
      }
      assert(decisions.length && (s.result || s.turn !== turn))
      assert.equal(positionKey(s), run.end)
      for (const move of run.suffix) {
        assert.equal(move.owner, decisionOwner(s))
        s = applyBattleAction(s, move.owner, move.action)
      }
      assert(s.result)
      assert.equal(positionKey(s), run.final)
      assert.equal(s.result.winner, run.winner)

      return { decisions, winner: run.winner, end: run.end }
    })

    return { index: path.index, runs }
  })
}

const output = file('training.jsonl')
writeFileSync(output, '')
for (const [id, result] of results.sort((a, b) => a.id - b.id).entries()) {
  assert.equal(result.id, id)
  const paths = checked(positions[id], result)
  appendFileSync(output, JSON.stringify({ id, owner: result.owner, paths }) + '\n')
}
writeFileSync(file('audit.json'), JSON.stringify({ ...complete, training: hash(bytes('training.jsonl')),
  unknown: [...unknown], positions: results.length }))
console.log('Verified turn and terminal states', results.length)
