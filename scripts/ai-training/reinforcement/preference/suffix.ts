import assert from 'node:assert/strict'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { applyBattleAction, type BattleAction } from '../../../../src/game/battle/index.ts'
import { MAX_ACTIONS, type ActionRecord } from '../../../ai-simulation/matches/match.ts'
import type { BatchScore, episodeSampler } from '../trajectory.ts'
import type { Branch } from './restore.ts'

// The first decision's draw has already occurred on both paths. The two
// seats share one sampling stream, just as in the source self-play games.
export async function finish(root: Branch, start: ReturnType<typeof episodeSampler>, score: BatchScore,
  control?: ActionRecord[]) {
  const { evidence: row } = root
  const index = control ? row.original : row.alternative
  const episode = start({ randomState: row.randomState })
  let state = applyBattleAction(root.state, row.owner, row.actions[index])
  const suffix: BattleAction[] = []
  let step = row.step
  while (!state.result) {
    if (++step > MAX_ACTIONS) throw new Error('Action limit in match ' + row.matchId)
    const owner = decisionOwner(state)
    const action = await episode.chooseBatched(state, owner, step, score)
    assert.ok(action)
    if (control) {
      const expected = control[step - 1]
      assert.equal(owner, expected.owner)
      assert.deepEqual(JSON.parse(JSON.stringify(action)), expected.action)
    }
    suffix.push(action)
    state = applyBattleAction(state, owner, action)
  }
  if (control) assert.equal(step, control.length)
  const { unknown } = episode.finish(state.result.winner)

  return { result: state.result, turns: state.turn, suffix, unknown }
}
