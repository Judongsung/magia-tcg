import assert from 'node:assert/strict'
import { AI_SETTINGS } from '../../../src/constants/battle/ai.ts'
import { TAUNT_FINISH_BEAM } from '../../../src/game/ai/strategies/beam/config.ts'
import { chooseBeamAction } from '../../../src/game/ai/strategies/beam/index.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import { winningPositions } from './winningPositions.ts'

const MIN_TURN = 16
const REPEATS = 41

function distribution(values: number[]) {
  const ordered = [...values].sort((a, b) => a - b)
  const at = (q: number) => Number(ordered[Math.ceil(ordered.length * q) - 1].toFixed(3))

  return { medianMs: at(.5), p95Ms: at(.95) }
}

function cloneBatch(states: BattleState[]) {
  const start = performance.now()
  for (const state of states) structuredClone(state)

  return performance.now() - start
}

// Select the recorded late-game position with the most ordinary beam previews; skip synthetic boards.
const positions = winningPositions(process.argv.slice(2)).filter(row => row.firstStep > 1 && row.state.turn >= MIN_TURN)
const profiles = positions.map(({ state }) => {
  const parents: BattleState[] = []
  let generated = 0
  const decide = () => chooseBeamAction(state, state.active, undefined, { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }, TAUNT_FINISH_BEAM)
  const expected = chooseBeamAction(state, state.active, undefined, { used: 0, limit: AI_SETTINGS.MAX_PREVIEWS }, TAUNT_FINISH_BEAM,
    (_first, _action, _depth, _leaf, _score, before, next) => {
      parents.push(before)
      generated += next.history.length - before.history.length
    })

  return { state, parents, generated, decide, expected }
}).sort((a, b) => b.parents.length - a.parents.length)
const sample = profiles[0]
if (!sample?.parents.length) throw new Error('No late-game search previews in the corpus')

const stripped = sample.parents.map(state => ({ ...state, history: [] }))
const full: number[] = []
const empty: number[] = []
const decisions: number[] = []

// Only detached copies are timed. No logging is intercepted during play or decision measurement.
for (let i = 0; i <= REPEATS; i++) {
  const start = performance.now()
  const action = sample.decide()
  const elapsed = performance.now() - start
  assert.deepEqual(action, sample.expected)
  const a = i % 2 ? cloneBatch(sample.parents) : cloneBatch(stripped)
  const b = i % 2 ? cloneBatch(stripped) : cloneBatch(sample.parents)
  if (i === 0) continue

  decisions.push(elapsed)
  full.push(i % 2 ? a : b)
  empty.push(i % 2 ? b : a)
}
console.log(JSON.stringify({ seed: sample.state.seed, turn: sample.state.turn, deck: sample.state.players[sample.state.active].deckId,
  repeats: REPEATS, previews: sample.parents.length, generatedEntries: sample.generated,
  copiedEntries: sample.parents.reduce((sum, state) => sum + state.history.length, 0),
  decision: distribution(decisions), fullCloneBatch: distribution(full), emptyCloneBatch: distribution(empty) }))
