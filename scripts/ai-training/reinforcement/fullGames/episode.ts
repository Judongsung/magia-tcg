import assert from 'node:assert/strict'
import { BATTLE_PHASE } from '../../../../src/constants/battle/rules.ts'
import type { DeckDefinition } from '../../../../src/game/decks/definition.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { replayMatch, type ActionRecord, type MatchRecord } from '../../../ai-simulation/matches/match.ts'
import { policyActions, type Candidate } from '../../policy/actions.ts'
import { turnStage } from '../preference/dataset/classify.ts'
import { START } from '../preference/balance/strata.ts'
import { family } from '../league/schedule.ts'
import { observeTransition } from '../turnDifference/boundary.ts'
import { boardTargets, outcome, TURN_RESULT } from '../turnDifference/targets.ts'

export const HORIZONS = ['immediate', 'turnEnd', 'nextOwn'] as const
const TURNS_TO_NEXT_OWN = 2
type Board = ReturnType<typeof boardTargets>['values']
type Terminal = ReturnType<typeof outcome>
type Endpoint = Board | Terminal
type Encode<T> = (s: BattleState, owner: PlayerIndex, candidates: Candidate[]) => T

function difference(before: Board, after: Endpoint): Endpoint {
  if (typeof after === 'string') return after
  assert.equal(before.length, after.length)

  return after.map((value, index) => {
    const base = before[index]

    return value === null || base === null ? null : value - base
  })
}

// Capture actual turn boundaries even when the last action was forced or the
// other player resolved a pending choice. Keep only public scalar snapshots.
export function snapshots() {
  const endings = new Map<number, Board>()
  const starts = new Map<number, Board>()
  let fields: string[] | undefined
  let last: BattleState | undefined
  let values: Board

  function board(s: BattleState) {
    if (last !== s) {
      const fresh = boardTargets(s, s.active)
      fields ??= fresh.fields
      values = fresh.values
      last = s
    }

    return values
  }

  function capture(s: BattleState) {
    if (!s.turn) return
    assert.ok(!s.result && !endings.has(s.turn))
    // beginTurn mutates this state immediately after returning. Do not cache it.
    endings.set(s.turn, boardTargets(s, s.active).values)
  }

  function observe(before: BattleState, actor: PlayerIndex) {
    if (actor === before.active && !starts.has(before.turn)) starts.set(before.turn, board(before))
  }

  function prepare(before: BattleState, after: BattleState) {
    const { turn, active } = before
    const base = board(before)
    const switched = turn !== after.turn
    assert.equal(switched, endings.has(turn))
    // A pending choice is a distinct decision. "Immediate" stops at its prompt.
    const immediate = switched ? endings.get(turn)! : after.result
      ? outcome(after.result.winner, active) : board(after)

    return (winner: PlayerIndex | null, finalTurn: number) => {
      const final = outcome(winner, active)
      const nextTurn = turn + TURNS_TO_NEXT_OWN
      assert.ok(endings.has(turn) || turn === finalTurn)
      assert.ok(starts.has(nextTurn) || nextTurn >= finalTurn)
      const frames = [immediate, endings.get(turn) ?? final, starts.get(nextTurn) ?? final]

      return { frames: frames.map(frame => difference(base, frame)), final }
    }
  }

  return { capture, observe, prepare, fields: () => fields }
}

export function replayEpisode<T>(decks: readonly [DeckDefinition, DeckDefinition], match: MatchRecord,
  actions: ActionRecord[], encode: Encode<T>, allowedSteps?: ReadonlySet<number>) {
  const frames = snapshots()
  const counts = { actions: 0, mulligan: 0, offTurn: 0, sampled: 0, forced: 0, eligible: 0, candidates: 0 }
  const labels: ReturnType<typeof frames.prepare>[] = []
  let excluded = 0
  const rows: { step: number; turn: number; owner: PlayerIndex; cell: string; selected: number
    count: number; h: number; d: number; f: number; packet: T }[] = []
  const result = observeTransition(frames.capture, () => replayMatch(decks, match, actions, false, (s, entry, after) => {
    counts.actions++
    if (s.phase === BATTLE_PHASE.MULLIGAN) { counts.mulligan++; return }
    assert.equal(s.phase, BATTLE_PHASE.PLAYING)
    const { owner, step, turn } = entry
    frames.observe(s, owner)
    if (s.active !== owner) { counts.offTurn++; return }
    // Always replay the complete trajectory and observe its boundaries, even
    // when an earlier pass already trained on the common opening sequence.
    if (allowedSteps && !allowedSteps.has(step)) { excluded++; return }
    const { candidates, selected, sampled } = policyActions(s, owner, entry.action)
    if (sampled) { counts.sampled++; return }
    if (candidates.length < 2) { counts.forced++; return }
    assert.ok(selected >= 0 && selected < candidates.length, 'Recorded move missing from the legal set')
    const player = s.players[owner]
    const seat = match.startingPlayer === owner ? START.FIRST : START.SECOND
    const cell = [family(decks[owner]), turnStage(turn), seat].join('/')
    counts.eligible++
    counts.candidates += candidates.length
    // The encoder never receives the outcome, policy ID, future states or logged selection.
    rows.push({ step, turn, owner, cell, selected, count: candidates.length,
      h: player.health, d: player.deck.length, f: player.fatigue, packet: encode(s, owner, candidates) })
    labels.push(frames.prepare(s, after))
  }))
  assert.ok(result)
  assert.equal(counts.eligible + counts.offTurn + counts.forced + counts.sampled + counts.mulligan + excluded, counts.actions)
  const schema = { fields: frames.fields(), horizons: HORIZONS, classes: Object.values(TURN_RESULT) }

  return { counts, excluded, schema, rows: rows.map((row, i) => ({ ...row, target: labels[i](result.winner, match.turns) })) }
}
