import assert from 'node:assert/strict'
import test from 'node:test'
import { addUnit, scenario } from '../helpers/scenario.mjs'
import { turnStage } from '../../scripts/ai-training/reinforcement/preference/dataset/classify.ts'
import { boardMargin, trackLead } from '../../scripts/ai-training/reinforcement/preference/extraction/board.ts'
import { decision, situation, tagEnding, trackSwings } from '../../scripts/ai-training/reinforcement/preference/extraction/criteria.ts'
import { rank } from '../../scripts/ai-training/reinforcement/preference/extraction/ranking.ts'
import { MAX_POSITIONS, selectPositions } from '../../scripts/ai-training/reinforcement/preference/extraction/sample.ts'

const pair = { recorded: 0, original: 0, alternative: 1, before: 0, after: 0 }

function choice(step, turn, owner, ...extra) {
  return { ...pair, step, turn, owner, signature: String(step),
    reasons: new Set([turnStage(turn), ...extra]), swings: [] }
}

test('두 보정망이 서로 다른 수를 골랐을 때 실제 기록의 제3 후보를 따로 보존한다', () => {
  const base = [1, 2, 0], before = [5, 0, 1], after = [0, 2, 1]
  const verify = () => assert.fail('CPU comparison is unnecessary')
  const extract = (recorded, right) => rank(7, recorded, base, [...base, ...before, ...right], verify)

  assert.deepEqual(extract(2, after), { ...pair, step: 7, recorded: 2, after: 1 })
  assert.deepEqual(extract(1, after), { ...pair, step: 7, recorded: 1, original: 1, alternative: 0, after: 1 })
  assert.deepEqual(extract(2, before), { ...pair, step: 7, recorded: 2, original: 2 })
  assert.throws(() => rank(7, 2, base, [...before, ...before, ...after], verify), /scores changed/)
})

test('박빙과 동점은 정밀 점수로 재확인하고 같은 입력을 건너뛴다', () => {
  const base = [2, 2, 1]
  const exact = { scores: [base, base, base], arms: [[1], [1], [0]] }
  const ranked = rank(8, 0, base, [...base, ...base, 2, 2.00001, 1], () => exact)
  assert.deepEqual(ranked, { ...pair, step: 8, alternative: 2 })
  assert.equal(rank(8, 0, base, [...base, ...base, ...base], () => ({ ...exact, arms: [[1], [1], [1]] })), undefined)
  assert.throws(() => rank(8, 0, base, [...base, ...base, 2, 2, 0], () => exact), /score drift/)
})

test('단계 경계와 종료 직전 두 턴은 독립적으로 태그한다', () => {
  const steps = [1, 4, 5, 10, 11, 12].map(turn => choice(turn, turn, 0))
  tagEnding(steps, 12)
  assert.deepEqual(steps.map(c => [...c.reasons]), [['early'], ['early'], ['middle'], ['middle'],
    ['late', 'ending'], ['late', 'ending']])
  const early = choice(3, 3, 0)
  tagEnding([early], 4)
  assert.deepEqual([...early.reasons], ['early', 'ending'])
})

test('위기는 공개 전장의 다음 공격과 도발을 고려하고 손패 및 덱 고갈은 따로 구분한다', () => {
  const state = scenario('emp-recruit')
  state.active = 0
  state.turn = 10
  const player = state.players[0]
  player.health = 5
  player.deck.length = 3
  const threat = addUnit(state, 1, 'emp-recruit')
  Object.assign(threat, { attack: 5, attacked: true })
  assert.deepEqual(situation(state, 0, { ...pair, after: 1 }),
    new Set(['middle', 'low-hand', 'low-deck', 'hero-danger', 'disagreement']))
  addUnit(state, 0, 'emp-guard', ['taunt'])
  assert.deepEqual(situation(state, 0, pair), new Set(['middle', 'low-hand', 'low-deck']))
  assert.equal(threat.attacked, true)
})

test('전장 우위는 기준 좌석을 고정하고 근소한 변화나 오래된 우위와의 비교를 제외한다', () => {
  const left = { units: 1, attack: 4, health: 4 }
  const right = { units: -1, attack: -3, health: -2 }
  const neutral = { units: 0, attack: 0, health: 0 }
  const lead = trackLead()
  assert.equal(lead(1, 1, left), undefined)
  assert.equal(lead(2, 2, neutral), undefined)
  assert.deepEqual(lead(3, 3, right), { step: 3, turn: 3, from: 0, to: 1, before: left, after: right })
  assert.equal(lead(4, 4, neutral), undefined)
  assert.equal(lead(5, 6, left), undefined)
  assert.equal(lead(6, 6, { units: 1, attack: 1, health: 1 }), undefined)
  assert.equal(lead(7, 6, { units: -1, attack: -1, health: -1 }), undefined)
  assert.equal(lead(8, 6, { units: -1, attack: 5, health: 5 }).to, 0)
})

test('강제 후속 처리로 전장이 바뀌어도 전개와 응수 직전 판단에 각각 역전 방향을 남긴다', () => {
  const board = (active, units) => ({ active, players: [0, 1].map(i => ({ board: units[i] ?? [] })) })
  const minion = { health: 3, attack: 3 }
  const empty = board(0, [])
  const advance = board(0, [[minion, minion]])
  const response = board(1, [[minion, minion]])
  const result = board(1, [[{ ...minion, health: 0 }], [minion]])
  assert.deepEqual(boardMargin(result), { units: -1, health: -3, attack: -3 })
  const setup = choice(1, 3, 0), pass = choice(2, 3, 0), play = choice(3, 4, 1)
  const track = trackSwings()
  const entry = (c, type) => ({ step: c.step, turn: c.turn, owner: c.owner, action: { type } })
  track(empty, entry(setup, 'summon'), advance, setup)
  track(advance, entry(pass, 'end-turn'), response, pass)
  track(response, entry(play, 'cast'), response, play)
  track(response, entry(choice(4, 4, 1), 'select-effect'), result)
  assert.deepEqual(setup.swings, play.swings)
  assert.equal(setup.swings[0].step, 4)
  assert.ok(setup.reasons.has('board-loss') && play.reasons.has('board-gain'))
  assert.equal(pass.swings.length, 0)
})

test('같은 턴의 같은 출처 조합과 겹친 조건은 한 번만 기록한다', () => {
  const state = scenario('emp-recruit')
  const moves = [1, 2].map(target => ({ action: { type: 'attack', target, attackerId: 4 } }))
  const a = decision(state, 0, { ...pair, step: 1 }, moves)
  const b = decision(state, 0, { ...pair, step: 2, original: 1, alternative: 0 }, moves.toReversed())
  tagEnding([a, b], state.turn)
  const selected = selectPositions([a, b], 79)
  assert.equal(selected.length, 1)
  assert.equal(selected[0].weight, 1)
  assert.ok(selected[0].choice.reasons.has('ending'))
  assert.deepEqual(selectPositions([], 42), [])
})

test('선정은 시드에 따라 재현되고 앞뒤 전환 쌍과 단계별 슬롯 및 경기별 총 가중치를 유지한다', () => {
  const list = Array.from({ length: 18 }, (_, i) => choice(i + 1, i + 1, i % 2, 'disagreement'))
  tagEnding(list, 18)
  for (const step of [6, 8, 10, 12]) {
    const swing = { step, from: 0, to: 1 }
    for (const c of list.slice(step - 2, step)) {
      c.swings.push(swing)
      c.reasons.add(c.owner ? 'board-gain' : 'board-loss')
    }
  }
  for (const seed of [1, 2, 7, 44, 2026]) {
    const picks = selectPositions(list, seed)
    assert.equal(picks.length, MAX_POSITIONS)
    assert.deepEqual(selectPositions(list, seed), picks)
    assert.equal(picks.reduce((sum, p) => sum + p.weight, 0), 1)
    assert.deepEqual(new Set(picks.map(p => p.slot)),
      new Set(['early', 'middle', 'late', 'board-gain', 'board-loss', 'random', 'disagreement', 'ending']))
    const events = picks.filter(p => p.slot.startsWith('board-'))
    assert.equal(events[0].choice.swings[0].step, events[1].choice.swings[0].step)
  }
})
