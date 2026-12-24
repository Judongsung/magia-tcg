import assert from 'node:assert/strict'
import { SCORE_TOLERANCE, scoreError } from '../../sampling.ts'
import { distinguishable } from '../selection.ts'

export const RANKS = 'ranks.jsonl'
export const GROUP_SIZE = 64
export type Ranking = { step: number; recorded: number; original: number; alternative: number; before: number; after: number }
export type RankedGame = { matchId: number; seed: number; choices: Ranking[]; skipped: number; checks: number }

type Scores = [number[], number[], number[]]
const top = (scores: number[]) => scores.indexOf(Math.max(...scores))

function close(scores: number[], index: number) {
  return scores.some((score, i) => i !== index && Math.abs(score - scores[index]) <= 2 * SCORE_TOLERANCE)
}

// A disagreement can involve two moves that were both passed over by the
// sampled actor. Keep its recorded index separately from the compared pair.
export function rank(step: number, recorded: number, logged: number[], packed: number[],
  verify: () => { scores: Scores; arms: number[][] }, audit = false): Ranking | undefined {
  const n = logged.length
  assert.ok(n >= 2 && packed.length === 3 * n)
  const scores: Scores = [packed.slice(0, n), packed.slice(n, 2 * n), packed.slice(2 * n)]
  assert.ok(scoreError(scores[0], logged) < SCORE_TOLERANCE, 'Source policy scores changed')
  let arms: number[][] | undefined
  if (audit || close(scores[0], recorded) || scores.slice(1).some(v => close(v, top(v)))) {
    const exact = verify()
    for (const [i, row] of scores.entries()) {
      assert.ok(scoreError(row, exact.scores[i]) < SCORE_TOLERANCE, 'Preference score drift')
      scores[i] = exact.scores[i]
    }
    arms = exact.arms
  }
  const before = top(scores[1]), after = top(scores[2])
  const original = before === after || after === recorded ? recorded : before
  const others = before === after
    ? scores[0].map((_, i) => i).filter(i => i !== recorded).sort((a, b) => scores[0][b] - scores[0][a])
    : [original === before ? after : before]
  const alternative = arms ? distinguishable(arms, original, others) : others[0]
  if (alternative === undefined) return

  return { step, recorded, original, alternative, before, after }
}
