import assert from 'node:assert/strict'
import test from 'node:test'
import { saveCompletedBattle } from '../src/data/battle/history.ts'
import { applyBattleAction } from '../src/game/battle/index.ts'
import { scenario } from './scenario.mjs'

test('같은 시드의 자유 대전과 모험을 별도 기록으로 보관하고 마지막 결과 이벤트까지 저장한다', t => {
  const entries = new Map()
  useStorage(t, (key, value) => entries.set(key, value))
  const initial = scenario('emp-recruit')
  const context = { mode: 'adventure', act: 1, stage: 'firstBattle', runSeed: 44 }
  const lost = applyBattleAction(initial, 0, { type: 'surrender' })
  const won = applyBattleAction(initial, 1, { type: 'surrender' })

  assert.throws(() => saveCompletedBattle(initial, context), /unfinished/)
  assert.equal(entries.size, 0)
  saveCompletedBattle(lost, context)
  saveCompletedBattle(won, { mode: 'standard' })

  const records = [...entries.values()].map(value => JSON.parse(value))

  assert.equal(records.length, 2)
  assert.notEqual(records[0].id, records[1].id)
  assert.equal(records[0].stage, context.stage)
  assert.equal(records[0].runSeed, context.runSeed)
  assert.deepEqual(records[0].result, lost.result)
  assert.deepEqual(records[1].entries, JSON.parse(JSON.stringify(won.history)))
  assert.equal(records[0].entries.at(-1).winner, 1)
  assert.deepEqual(records[0].players, initial.players.map(({ deckId, heroId }) => ({ deckId, heroId })))
})

function useStorage(t, setItem) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { setItem } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
}

test('기록을 저장할 수 없으면 호출자에게 오류를 전달한다', t => {
  useStorage(t, () => { throw new Error('Storage quota exceeded') })
  const state = applyBattleAction(scenario('emp-recruit'), 0, { type: 'surrender' })

  assert.throws(() => saveCompletedBattle(state, { mode: 'standard' }), /quota/)
})
