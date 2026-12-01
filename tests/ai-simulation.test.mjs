import assert from 'node:assert/strict'
import test from 'node:test'
import { simulateMatch, replayMatch } from '../scripts/ai-simulation/match.ts'
import { decks } from '../src/data/decks/index.ts'
import { createBattle } from '../src/game/battle/setup.ts'

const pair = ['hellfire-hanna', 'hellfire-joshua'].map(id => decks.find(deck => deck.id === id))
const setup = { matchId: 1, deckIds: pair.map(deck => deck.id), seed: 44, startingPlayer: 1 }

test('NPC끼리의 대전 기록을 JSON에서 복원하고 같은 AI 판단을 재현한다', () => {
  const { match, actions } = simulateMatch(pair, setup)
  const saved = JSON.parse(JSON.stringify(actions))

  assert.throws(() => createBattle(pair), /Opponent-only hero/)
  assert.equal(match.error, undefined)
  assert.ok(match.result)
  assert.deepEqual(replayMatch(pair, match, saved, true), match.result)
  assert.throws(() => replayMatch(pair, match, saved.slice(1)), /Incomplete action log/)
})

test('행동 상한에 도달하면 마지막 정상 행동까지 재생 가능하며 무승부로 집계하지 않는다', () => {
  const { match, actions } = simulateMatch(pair, setup, 3)

  assert.match(match.error, /Action limit/)
  assert.equal(match.result, null)
  assert.equal(match.actionCount, 3)
  assert.equal(replayMatch(pair, match, actions), null)
})
