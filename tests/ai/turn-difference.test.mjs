import assert from 'node:assert/strict'
import test from 'node:test'
import { installTurnBoundary, observeTransition } from '../../scripts/ai-training/reinforcement/turnDifference/boundary.ts'

installTurnBoundary()
const { scenario, addUnit } = await import('../helpers/scenario.mjs')
const { applyBattleAction } = await import('../../src/game/battle/index.ts')
const { applyStatBuff, refreshAuras } = await import('../../src/game/battle/board/auras.ts')
const { addStatus } = await import('../../src/game/battle/board/status.ts')
const { BATTLE_RULES } = await import('../../src/constants/battle/rules.ts')
const { policyActions } = await import('../../scripts/ai-training/policy/actions.ts')
const { fingerprint } = await import('../../scripts/ai-training/reinforcement/preference/dataset/format.ts')
const { hash } = await import('../../scripts/ai-training/reinforcement/planGeneration.ts')
const { runBranch } = await import('../../scripts/ai-training/reinforcement/turnDifference/rollout.ts')
const { boardTargets } = await import('../../scripts/ai-training/reinforcement/turnDifference/targets.ts')
const { evaluatePair } = await import('../../scripts/ai-training/reinforcement/turnDifference/pairs.ts')

const end = { type: 'end-turn' }
const finish = () => end
const attack = (a, target = 'hero') => ({ type: 'attack', attackerId: a.instanceId, target })
const names = boardTargets(scenario('emp-guard'), 0).fields
const fields = values => Object.fromEntries(names.map((k, i) => [k, values[i]]))

test('비공개 적의 추정치는 정답에 섞지 않고 공개된 유효 도발과 개체 수는 남긴다', () => {
  const state = scenario('emp-guard')
  const hidden = addUnit(state, 1, 'emp-guard', ['taunt', 'shield'])
  hidden.concealedCost = 3
  addUnit(state, 1, 'emp-recruit', ['taunt'])
  addStatus(state.players[1].statuses, 'poison', 0, 1, 2)
  const read = owner => fields(boardTargets(state, owner).values)
  const first = read(0)

  assert.equal(new Set(names).size, 24)
  assert.equal(first['own.attack'], 0)
  assert.equal(first['enemy.heroPoison'], 2)
  assert.equal(first['enemy.units'], 2)
  assert.equal(first['enemy.taunt'], 1)
  assert.equal(first['enemy.concealed'], 1)
  for (const k of ['attack', 'health', 'shield', 'stealth', 'immune', 'cooling', 'poison']) {
    assert.equal(first['enemy.' + k], null)
  }
  assert.equal(read(1)['own.shield'], 1)
  hidden.attack = 100
  hidden.health = 100
  hidden.tags = ['immune']
  assert.deepEqual(first, read(0))
})

test('불가해 하수인의 생명력은 양측 모두에게 비공개이지만 공격력은 공개된다', () => {
  const state = scenario('emp-guard')
  const unit = addUnit(state, 0, 'emp-guard', ['inscrutable'])
  for (const owner of [0, 1]) {
    const board = fields(boardTargets(state, owner).values)
    const side = owner === 0 ? 'own' : 'enemy'
    assert.equal(board[side + '.health'], null)
    assert.equal(board[side + '.attack'], unit.attack)
  }
})

test('임시 강화 만료, 버린 카드의 반응, 냉각 감소까지 반영하고 다음 턴 중독과 드로우는 제외한다', () => {
  const state = scenario('cult-special-offering')
  state.players[0].hand[0].discardAtTurnEnd = true
  const unit = addUnit(state, 0, 'emp-guard')
  const power = unit.attack
  const health = unit.health
  applyStatBuff(state, 0, unit, 2, 2, 1)
  refreshAuras(state)
  addStatus(unit.statuses = {}, 'cooling', 1, 1, 1, 1)
  addStatus(state.players[1].statuses, 'poison', 0, 1, 2)
  const original = fingerprint(state)
  const actual = runBranch(state, end, finish)
  const board = fields(actual.values)
  assert.equal(board['own.cooling'], 0)
  assert.equal(board['own.attack'], power + 1)
  assert.equal(board['own.health'], health + 1)
  assert.equal(board['enemy.heroHealth'], state.players[1].health)
  assert.equal(board['enemy.heroPoison'], 2)
  assert.equal(actual.flags.draw, false)
  const next = applyBattleAction(state, 0, end)
  let seen = 0
  const observed = observeTransition(s => {
    seen++
    assert.deepEqual(boardTargets(s, 0).values, actual.values)
  }, () => applyBattleAction(state, 0, end))
  assert.equal(seen, 1)
  assert.equal(fingerprint(observed), fingerprint(next))
  assert.deepEqual(observed, next)
  assert.equal(next.players[1].health, board['enemy.heroHealth'] - 2)
  assert.equal(fingerprint(state), original)
})

test('상대 턴 시작 탈진은 이번 턴 승리로 세지 않는다', () => {
  const state = scenario('emp-guard')
  state.players[1].deck = []
  state.players[1].health = 1
  const path = runBranch(state, end, finish)
  assert.equal(path.end, 'continue')
  assert.equal(path.afterSwitch, 'fatigue')
  assert.deepEqual(path.direct, path.values)
  assert.equal(fields(path.values)['enemy.heroHealth'], 1)
  assert.equal(path.flags.draw, false)
})

test('해당 턴에 확정한 승패와 무승부에는 전장 정답이 없고 상한 중단은 따로 구분한다', () => {
  const state = scenario('emp-guard')
  const ready = addUnit(state, 0, 'emp-guard')
  state.players[1].health = 1
  for (const [action, result] of [[attack(ready), 'win'], [{ type: 'surrender' }, 'loss']]) {
    const path = runBranch(state, action, finish)
    assert.equal(path.end, result)
    assert.equal(path.values, null)
  }
  state.turn = BATTLE_RULES.TURN_LIMIT
  assert.equal(runBranch(state, end, finish).end, 'draw')
  assert.equal(runBranch(state, end, finish, undefined, 0).incomplete, true)
})

test('상대의 사망 효과 선택을 처리하고 아군 후속 행동으로 돌아온다', () => {
  const state = scenario('emp-recruit')
  state.deferOpponentChoices = true
  const unit = addUnit(state, 0, 'emp-recruit')
  const victim = addUnit(state, 1, 'seria-cocoon-sentinel')
  victim.health = unit.attack
  const path = runBranch(state, attack(unit, victim.instanceId), (s, owner) => {
    assert.equal(owner, 0)
    return end
  })
  assert.equal(path.end, 'continue')
  assert.equal(path.flags.otherChoice, true)
  assert.equal(path.direct, null)
  assert.equal(path.actions[1].owner, 1)
  assert.equal(path.actions.at(-1).owner, 0)
})

test('두 공격 순서가 같은 전장에 합류한다. 훈련 쌍은 저장된 방향을, 검증 동점은 원래 순서를 따른다', () => {
  const state = scenario('emp-guard')
  const units = [addUnit(state, 0, 'emp-guard'), addUnit(state, 0, 'emp-recruit')]
  const actions = policyActions(state, 0).candidates.map(c => c.action)
  const pair = units.map(u => actions.findIndex(a => a.attackerId === u.instanceId && a.target === 'hero'))
  const root = { owner: 0, t: state.turn, h: state.players[0].health, count: actions.length,
    stateHash: fingerprint(state), candidateHash: hash(JSON.stringify(actions)) }
  const scores = actions.map((_, i) => pair.includes(i) ? 1 : 0)
  const teacher = { score: () => ({ scores }), choose: s => {
    const next = s.players[0].board.find(u => u && !u.attacked)
    return next ? attack(next) : end
  } }
  const valid = evaluatePair(state, root, teacher)
  assert.deepEqual(valid.pair, [...pair].sort((a, b) => a - b))
  const flipped = [...valid.pair].reverse()
  const training = evaluatePair(state, root, teacher, undefined, flipped, scores)
  assert.deepEqual(training.pair, flipped)
  assert.deepEqual(training.branches[0].values, training.branches[1].values)
  assert.deepEqual(training.branches, [...valid.branches].reverse())
  assert.throws(() => evaluatePair(state, { ...root, candidateHash: 'wrong' }, teacher))
  assert.throws(() => evaluatePair(state, root, teacher, undefined, [0, 0]))
  assert.throws(() => evaluatePair(state, root, teacher, undefined, pair, []))
  assert.equal(fingerprint(state), root.stateHash)
})

test('오라 제공자가 사망한 뒤의 유효 도발을 계산한다', () => {
  const state = scenario('neutral-lord-fondue')
  const body = addUnit(state, 0, 'emp-recruit')
  const play = policyActions(state, 0).candidates.find(c => c.action.instanceId === state.players[0].hand[0].instanceId)
  const active = applyBattleAction(state, 0, play.action)
  const source = active.players[0].board.find(u => u && u.instanceId !== body.instanceId)
  assert.equal(fields(boardTargets(active, 0).values)['own.taunt'], 1)
  source.summonedTurn = 0
  const guard = addUnit(active, 1, 'emp-guard')
  guard.attack = source.health
  const branch = runBranch(active, attack(source, guard.instanceId), finish)
  const board = fields(branch.values)
  assert.equal(board['own.units'], 1)
  assert.equal(board['own.taunt'], 0)
})
