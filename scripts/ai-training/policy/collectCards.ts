import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../ai-simulation/results/logs.ts'
import type { Member } from '../diversity/pool.ts'
import { SCHEDULE_FILE } from '../diversity/schedule.ts'
import { splitForSeed } from '../extract.ts'
import { decisionStats, MANIFEST } from './decisions.ts'
import { groupIndices, MAX_PER_SOURCE, policyActions } from './actions.ts'
import { encodeCandidates, POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { cardSelections, CARD_ROLES, type CardSelections } from './selectedCards.ts'

const [directory, ...datasets] = process.argv.slice(2)
if (!directory || !datasets.length) throw new Error('Expected new output directory and transition datasets')
const splits = Object.fromEntries(Object.values(TRAINING_SPLIT).map(split => [split, decisionStats()]))
const seen = new Set<string>()
let transitions

mkdirSync(directory)
for (const dataset of datasets) {
  const file = (name: string) => readFileSync(join(dataset, name))
  const manifest = JSON.parse(file(MANIFEST).toString())
  assert.equal(manifest.version, POLICY_VERSION)
  assert.deepEqual(manifest.columns, POLICY_COLUMNS)
  assert.equal(manifest.limit, MAX_PER_SOURCE)
  assert.ok(manifest.transitions)
  transitions ??= manifest.transitions
  assert.deepEqual(manifest.transitions, transitions)
  const { pool }: { pool: Member[] } = JSON.parse(readFileSync(join(manifest.source, SCHEDULE_FILE), 'utf8'))
  const decks = new Map(pool.map(({ deck }) => [deck.id, deck]))

  for (const split of Object.values(TRAINING_SPLIT)) {
    const summary = manifest.splits[split]
    if (!summary.games) continue
    const binary = file(split + '.bin')
    const labels = file(split + '.jsonl').toString().trim().split('\n')
    let offset = 0, game = 0
    for await (const { match, actions } of recordedGames(manifest.source)) {
      if (splitForSeed(match.seed) !== split) continue
      const [left, right] = match.deckIds.map(id => decks.get(id))
      const expected = JSON.parse(labels[game++])
      assert.ok(left && right && match.stateHash && !seen.has(match.stateHash))
      assert.equal(match.stateHash, expected.hash)
      seen.add(match.stateHash)
      const steps: Record<number, CardSelections> = {}
      let n = 0
      replayMatch([left, right], match, actions, false, (state, entry) => {
        if (state.phase !== BATTLE_PHASE.PLAYING) return
        const { owner, turn, step, action } = entry
        const { candidates, selected } = policyActions(state, owner, action)
        if (selected < 0 || candidates.length < 2) return
        assert.deepEqual([candidates.length, selected, turn, step, owner, groupIndices(candidates)], expected.labels[n++])
        const info = cardSelections()
        const rows = encodeCandidates(state, owner, candidates, POLICY_VERSION, info)
        assert.ok(binary.subarray(offset, offset + rows.length).equals(new Uint8Array(rows.buffer)))
        offset += rows.length
        if (info.groups.length) steps[step] = { cards: info.cards, groups: info.groups }
      })
      assert.equal(n, expected.labels.length)
      appendFileSync(join(directory, split + '.cards.jsonl'), JSON.stringify({ hash: expected.hash, steps }) + '\n')
    }
    assert.equal(offset, binary.length)
    assert.equal(game, summary.games)
    for (const suffix of ['.bin', '.jsonl', '.transitions.jsonl']) {
      appendFileSync(join(directory, split + suffix), file(split + suffix))
    }
    for (const key of Object.keys(splits[split]) as (keyof ReturnType<typeof decisionStats>)[]) {
      splits[split][key] += summary[key]
    }
  }
}
writeFileSync(join(directory, MANIFEST), JSON.stringify({
  datasets, version: POLICY_VERSION, columns: POLICY_COLUMNS, limit: MAX_PER_SOURCE, splits, transitions, roles: CARD_ROLES,
}, null, 2))
console.table(splits)
