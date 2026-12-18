import assert from 'node:assert/strict'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { policyActions } from '../policy/actions.ts'
import { turnProof, PROOF } from '../policy/turnProof.ts'
import { ANALYZED, loadSource, SCAN, VERIFIED } from './source.ts'
import { PROPOSED, type Comparison } from './screen.ts'
import { validate, VERDICT } from './validation.ts'
import { CATEGORY } from './signals.ts'

const INTERVAL = 20
const [directory] = process.argv.slice(2)
if (!directory) throw new Error('Expected a screened collection directory')

const source = await loadSource(directory)
const manifest = readRun(directory)
const scan = JSON.parse(readFileSync(join(directory, SCAN), 'utf8'))
const proposals: Comparison[] = readFileSync(join(directory, PROPOSED), 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x))
const pending = new Map<number, Comparison[]>()
for (const row of proposals) {
  if (!pending.has(row.matchId)) pending.set(row.matchId, [])
  pending.get(row.matchId)!.push(row)
}
const file = join(directory, VERIFIED)
writeFileSync(file, '')
let games = 0
let checked = 0
let pairs = 0
let accepted = 0

for await (const { match, actions } of recordedGames(directory)) {
  games++
  const items = pending.get(match.matchId)
  if (!items) continue
  const [left, right] = match.deckIds.map(id => manifest.decks.find(d => d.id === id)!)
  replayMatch([left, right], match, actions, false, (before, entry) => {
    for (const item of items) {
      if (item.step !== entry.step) continue
      assert.equal(item.seed, before.seed)
      assert.deepEqual(item.chosen, entry.action)
      const state = { ...before, history: [] }
      const target = policyActions(state, ANALYZED, item.alternative)
      const original = policyActions(state, ANALYZED, item.chosen)
      assert.ok(target.selected >= 0 && original.selected >= 0 && target.selected !== original.selected)
      if (item.category === CATEGORY.LETHAL) {
        const prove = turnProof(state)
        assert.equal(prove(item.chosen).status, PROOF.LOSS)
        assert.equal(prove(item.alternative, item.proof).status, PROOF.WIN)
      }
      const nextModel = (item.current + 1) % source.current.length
      const evidence = validate(state, item, source.current[nextModel].policy, source.prior[item.previous].policy)
      const record = { ...item, ...evidence, nextModel, chosenIndex: original.selected, alternativeIndex: target.selected }
      appendFileSync(file, JSON.stringify(record) + '\n')
      pairs += evidence.batches.reduce((sum, b) => sum + b.scores.length, 0)
      if (evidence.verdict === VERDICT.PROVEN || evidence.verdict === VERDICT.PREFERRED) accepted++
      if (++checked % INTERVAL === 0) console.log(checked, '/', proposals.length, pairs, accepted)
    }
  })
  pending.delete(match.matchId)
}
assert.equal(games, scan.games)
assert.equal(pending.size, 0)
assert.equal(checked, proposals.length)
console.log({ games, checked, pairs, accepted })
