import assert from 'node:assert/strict'
import { runLanes } from '../../batchedGames.ts'
import { MODEL, type directml } from '../../inference.ts'
import type { episodeSampler } from '../../trajectory.ts'
import { inputHash } from '../dataset/format.ts'
import { difference, pairedStarts, repetitions, verifySuffix } from '../replicates.ts'
import { finish } from '../suffix.ts'
import type { Task } from './positions.ts'

export const ROUNDS = 2
const CONTROLS = 4
const SIDES = 2
type Path = Awaited<ReturnType<typeof finish>>
type Service = ReturnType<typeof directml>
type Start = ReturnType<typeof episodeSampler>

export function comparison(item: Task, left: Path, right: Path) {
  const { owner } = item.root.evidence

  return { paths: [left, right], points: difference(owner, left.result, right.result) }
}

export async function labelBlock(items: Task[], start: Start, server: Service, batch: number, first: boolean) {
  const original: ReturnType<typeof comparison>[] = []
  const trials = new Map<number, ReturnType<typeof repetitions>>()
  let controls = 0
  await runLanes(server, batch, items.length, async i => {
    const item = items[i]
    const { root, game, recorded } = item
    const { evidence } = root
    const { matchId, original: left, alternative: right, step } = evidence
    const score = server.scorer(MODEL.CURRENT, matchId)
    // Both policies may disagree with the logged action. In that case neither
    // branch can borrow the original result.
    async function path(index: number) {
      const branch = { state: root.state, evidence: { ...evidence, alternative: index } }
      if (index !== recorded) return finish(branch, start, score)
      if (first && i < CONTROLS) {
        const control = await finish(root, start, score, game.actions)
        assert.deepEqual(control.result, game.match.result)
        controls++
      }

      return { result: game.match.result!, turns: game.match.turns,
        suffix: game.actions.slice(step).map(x => x.action), unknown: game.unknown }
    }
    const leftResult = await path(left)
    const rightResult = await path(right)
    original[i] = comparison(item, leftResult, rightResult)
    if (original[i].points) trials.set(i, repetitions(root, ROUNDS))
  })

  const matched = [...trials.keys()].sort((a, b) => a - b)
  const paths: Path[] = []
  await runLanes(server, batch, matched.length * ROUNDS * SIDES, async task => {
    const i = matched[Math.floor(task / (ROUNDS * SIDES))]
    const round = Math.floor(task / SIDES) % ROUNDS
    const branch = pairedStarts(items[i].root, trials.get(i)![round])[task % SIDES]
    const replay = await finish(branch, start, server.scorer(MODEL.CURRENT, branch.evidence.matchId))
    if (task < CONTROLS) verifySuffix(branch, replay)
    paths[task] = replay
  })
  let cursor = 0
  const labels = items.map((item, i) => {
    const { id, recorded, root: { evidence } } = item
    const { seed, matchId, step, turn, owner, original: a, alternative: b, randomState } = evidence
    const repeats = (trials.get(i) ?? []).map(seeds => {
      const left = paths[cursor++], right = paths[cursor++]

      return { seeds, ...comparison(item, left, right) }
    })
    const vote = repeats.reduce((sum, trial) => sum + Math.sign(trial.points), 0) / ROUNDS

    return { id, recorded, seed, matchId, step, turn, owner, original: a, alternative: b, randomState,
      inputHash: inputHash(evidence), ...original[i], repeats, vote }
  })
  assert.equal(cursor, paths.length)

  return { labels, controls, informative: matched.length, effective: labels.filter(row => row.vote).length }
}
