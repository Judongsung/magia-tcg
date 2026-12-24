import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { labelBlock } from '../../scripts/ai-training/reinforcement/preference/multi/rollouts.ts'

const face = id => ({ type: 'attack', attackerId: id, target: 'hero' })
const server = { scorer: () => () => assert.fail('Unneeded inference') }

function fixture(recorded) {
  const state = scenario('emp-recruit')
  state.active = 0
  state.turn = 7
  state.players[0].health = state.players[1].health = 1
  const a = addUnit(state, 0, 'emp-recruit')
  const b = addUnit(state, 0, 'emp-recruit')
  const enemy = addUnit(state, 1, 'emp-recruit')
  const evidence = { seed: 42, matchId: 1, step: 7, turn: 7, owner: 0, original: 0, alternative: 1,
    randomState: 108, actions: [face(a.instanceId), face(b.instanceId), { type: 'end-turn' }],
    shared: [1], arms: [[1], [2], [3]], scores: [3, 2, 1] }
  const game = { match: { result: { winner: 1 }, turns: 8 }, actions: [], unknown: [] }
  const item = { id: 'a', recorded, root: { state, evidence }, game }
  const start = () => ({ chooseBatched: () => face(enemy.instanceId), finish: () => ({ unknown: [] }) })

  return { item, start }
}

test('기록된 행동이 비교 후보에 없으면 두 행동을 모두 실행하며 원래 패배를 끌어오지 않는다', async () => {
  const { item, start } = fixture(2)
  const { labels: [label] } = await labelBlock([item], start, server, 2, false)

  assert.deepEqual(label.paths.map(p => p.result.winner), [0, 0])
  assert.equal(label.vote, 0)
  assert.equal(label.repeats.length, 0)
})

test('최초 비교가 갈린 경우에만 두 쌍을 재대전하고 각 재대전은 같은 전장에서 시작한다', async () => {
  const { item, start } = fixture(2)
  item.root.evidence.original = 2
  const before = structuredClone(item.root)
  const fields = await labelBlock([item], start, server, 2, false)
  const [label] = fields.labels

  assert.equal(fields.informative, 1)
  assert.equal(fields.effective, 1)
  assert.equal(label.vote, 1)
  assert.equal(label.repeats.length, 2)
  assert.deepEqual(label.repeats.map(r => r.paths.map(p => p.result.winner)), [[1, 0], [1, 0]])
  assert.equal(new Set(label.repeats.flatMap(r => Object.values(r.seeds))).size, 4)
  assert.deepEqual(item.root, before)
})
