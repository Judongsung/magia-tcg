import assert from 'node:assert/strict'
import type { BattleState } from '../../../../../src/game/battle/types.ts'
import type { Candidate } from '../../../policy/actions.ts'
import { describe } from '../dataset/classify.ts'
import { caseId, fingerprint, type IndexRow, type Position } from '../dataset/format.ts'
import type { Source } from '../selection.ts'
import { decision, REASON, tagEnding, trackSwings, type Decision, type Reason } from './criteria.ts'
import type { RankedGame } from './ranking.ts'
import { selectPositions } from './sample.ts'
import type { openSource } from './source.ts'

export const FORMAT = 'preference-positions-v1'
export type ExtractedIndex = IndexRow & {
  recorded: number; before: number; after: number; slot: Reason; reasons: Reason[]
  swings: Decision['swings']; weight: number
}
type Observation = { state: BattleState; candidates: Candidate[] }

export function extractGame(source: Awaited<ReturnType<typeof openSource>>, spec: Source, ranks: RankedGame) {
  const { fixture, matchId, split } = spec
  assert.ok(matchId === ranks.matchId && fixture.seed === ranks.seed)
  const decisions: Decision[] = []
  const observations = new Map<number, Observation>()
  const track = trackSwings()
  let eligible = 0
  const game = source.replay(spec, (state, entry, next, row, candidates) => {
    let choice: Decision | undefined
    if (row && candidates) {
      eligible++
      const pair = ranks.choices[decisions.length]
      if (pair?.step === entry.step) {
        const { recorded, before, after, original, alternative } = pair
        assert.ok(recorded === row.selected && original !== alternative)
        for (const i of [original, alternative, before, after]) assert.ok(Number.isInteger(i) && candidates[i])
        if (before !== after) {
          assert.deepEqual(new Set([original, alternative]), new Set([before, after]))
        } else assert.equal(original, recorded)
        choice = decision(state, entry.owner, pair, candidates)
        decisions.push(choice)
        observations.set(entry.step, { state, candidates })
      }
    }
    track(state, entry, next, choice)
  })
  assert.equal(decisions.length, ranks.choices.length)
  assert.equal(eligible, decisions.length + ranks.skipped)
  tagEnding(decisions, game.match.turns)
  const selected = selectPositions(decisions, fixture.seed)
  const { seed, tier } = fixture
  const { startingPlayer, deckIds } = game.match
  const records = selected.map(({ choice, slot, weight }) => {
    const { step, turn, owner, original, alternative, before, after, recorded, swings } = choice
    const { state, candidates } = observations.get(step)!
    const actions = candidates.map(c => c.action)
    const stateHash = fingerprint(state)
    const id = caseId(source.plan.catalog, { stateHash, owner, original, alternative, actions })
    const fields = { id, seed, matchId, split, tier, step, turn, owner }
    // The model input can be reconstructed from the prefix alone. Ending,
    // reversal and model-vote annotations live only in the separate index.
    const position: Position = { ...fields, startingPlayer, deckIds, stateHash, actions, original, alternative,
      prefix: game.actions.slice(0, step - 1).map(({ owner, action }) => ({ owner, action })) }
    const reasons = [...choice.reasons]
    if (slot === REASON.RANDOM) reasons.push(slot)
    const info = describe(state, owner, candidates[original], candidates[alternative])
    const tags = [...new Set([...info.tags, ...reasons])].sort()
    const index: ExtractedIndex = { ...fields, ...info, tags, reasons: reasons.sort(), swings, slot,
      before, after, recorded, weight }

    return { position, index }
  })

  return { records, total: game.decisions.length, eligible, distinct: decisions.length,
    disagreements: decisions.filter(d => d.before !== d.after).length, checks: ranks.checks }
}
