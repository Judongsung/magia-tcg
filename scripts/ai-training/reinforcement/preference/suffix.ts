import assert from 'node:assert/strict'
import { decisionOwner } from '../../../../src/game/ai/search.ts'
import { applyBattleAction, type BattleAction, type BattleState, type PlayerIndex } from '../../../../src/game/battle/index.ts'
import { MAX_ACTIONS, type ActionRecord } from '../../../ai-simulation/matches/match.ts'
import type { BatchScore, episodeSampler } from '../trajectory.ts'
import type { Branch } from './restore.ts'

// The first decision's draw has already occurred on both paths. The two
// seats share one sampling stream, just as in the source self-play games.
export async function finish(root: Branch, start: ReturnType<typeof episodeSampler>, score: BatchScore,
  control?: ActionRecord[]) {
  const episode = start({ randomState: root.evidence.randomState })
  const path = await followBranch(root, (s, owner, step) => episode.chooseBatched(s, owner, step, score), control)
  const { unknown } = episode.finish(path.result.winner)

  return { ...path, unknown }
}

type Choose = (state: BattleState, owner: PlayerIndex, step: number) =>
  BattleAction | undefined | Promise<BattleAction | undefined>

export async function followBranch(root: Branch, choose: Choose, control?: ActionRecord[]) {
  const { evidence: row } = root
  const index = control ? row.original : row.alternative
  let state = applyBattleAction(root.state, row.owner, row.actions[index])
  const suffix: BattleAction[] = []
  let step = row.step
  while (!state.result) {
    if (++step > MAX_ACTIONS) throw new Error('Action limit in match ' + row.matchId)
    const owner = decisionOwner(state)
    const action = await choose(state, owner, step)
    assert.ok(action)
    if (control) {
      const expected = control[step - 1]
      assert.equal(owner, expected.owner)
      assert.deepEqual(JSON.parse(JSON.stringify(action)), JSON.parse(JSON.stringify(expected.action)))
    }
    suffix.push(action)
    state = applyBattleAction(state, owner, action)
  }
  if (control) assert.equal(step, control.length)

  return { result: state.result, turns: state.turn, suffix }
}
