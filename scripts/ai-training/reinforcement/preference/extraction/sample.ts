import assert from 'node:assert/strict'
import { NONZERO_SEED, shuffle } from '../../../../../src/game/battle/random.ts'
import { deriveSeed } from '../../../policy/seeds.ts'
import { STAGE } from '../dataset/classify.ts'
import { REASON, type Decision, type Reason } from './criteria.ts'

const SELECTION_SEED = 62035
const BOARD = 'board'
const EVENTS = [BOARD, REASON.DANGER, REASON.LOW_DECK, REASON.LOW_HAND] as const
const EVENT_LIMIT = 2
export const MAX_POSITIONS = Object.keys(STAGE).length + EVENT_LIMIT + 3
export type Selection = { choice: Decision; slot: Reason; weight: number }

// The random slot is drawn before using ending or event tags. All other slots
// prefer a new turn and cannot reuse the same pair of sources on a turn.
export function selectPositions(choices: Decision[], seed: number): Selection[] {
  if (!choices.length) return []
  assert.equal(new Set(choices.map(c => c.step)).size, choices.length)
  const rng = { randomState: deriveSeed(SELECTION_SEED, seed) || NONZERO_SEED }
  const order = choices.slice()
  shuffle(rng, order)
  const seen = new Set<string>()
  const turns = new Set<number>()
  const picks: Selection[] = []

  function take(slot: Reason, options: Decision[]) {
    const available = options.filter(c => !seen.has(c.signature))
    const choice = available.find(c => !turns.has(c.turn)) ?? available[0]
    if (!choice) return
    seen.add(choice.signature)
    turns.add(choice.turn)
    picks.push({ choice, slot, weight: 0 })
  }

  function tagged(reason: Reason) {
    return order.filter(c => c.reasons.has(reason))
  }

  take(REASON.RANDOM, order)
  take(REASON.DISAGREEMENT, tagged(REASON.DISAGREEMENT))
  take(REASON.ENDING, tagged(REASON.ENDING))

  const limit = picks.length + EVENT_LIMIT
  const events = [...EVENTS]
  shuffle(rng, events)
  for (const event of events) {
    if (picks.length === limit) break
    if (event !== BOARD) {
      take(event, tagged(event))
      continue
    }
    // If two slots are available, try to capture the setup and response
    // belonging to one and the same swing.
    const anchors = order.filter(c => c.swings.length && !seen.has(c.signature))
    if (!anchors.length) continue
    const entries = anchors.flatMap(choice => choice.swings.map(swing => ({ choice, swing })))
    const bySwing = new Map<number, typeof entries>()
    for (const entry of entries) {
      const step = entry.swing.step
      if (!bySwing.has(step)) bySwing.set(step, [])
      bySwing.get(step)!.push(entry)
    }
    const groups = [...bySwing.values()]
    const pair = groups.find(group => group.length >= limit - picks.length) ?? groups[0]
    for (const { choice, swing } of pair) {
      if (picks.length === limit) break
      take(choice.owner === swing.to ? REASON.GAIN : REASON.LOSS, [choice])
    }
  }
  for (const stage of Object.values(STAGE)) take(stage, tagged(stage))
  assert.ok(picks.length <= MAX_POSITIONS)
  for (const pick of picks) pick.weight = 1 / picks.length

  return picks.sort((a, b) => a.choice.step - b.choice.step)
}
