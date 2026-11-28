import assert from 'node:assert/strict'
import test from 'node:test'
import { TUTORIAL_CHAPTERS } from '../src/data/tutorial/chapters.ts'
import { emptyProgress, finishChapter } from '../src/data/tutorial/progress.ts'
import { applyBattleAction, legalBattleActions } from '../src/game/battle/index.ts'
import { createTrainingBattle, matchesTrainingStep } from '../src/game/tutorial/training.ts'

function options(state, step) {
  return legalBattleActions(state, 0).filter(action => matchesTrainingStep(state, step, action))
}

test('손패와 마나 훈련은 마나 결정, 빈칸 소환, 턴 종료 순으로만 진행된다', () => {
  const [chapter] = TUTORIAL_CHAPTERS
  const initial = createTrainingBattle(chapter)
  const token = options(initial, chapter.steps[0])

  assert.deepEqual(token.map(action => action.type), ['mana-token'])

  const funded = applyBattleAction(initial, 0, token[0])
  const placements = options(funded, chapter.steps[1])

  assert.equal(funded.players[0].mana, 2)
  assert.equal(placements.length, funded.players[0].board.length)
  for (const placement of placements) {
    const next = applyBattleAction(funded, 0, placement)

    assert.equal(next.players[0].board[placement.slot].cardId, 'emp-guard')
    assert.deepEqual(options(next, chapter.steps[2]), [{ type: 'end-turn' }])
  }
})

test('전투와 주문 훈련은 도발 제거, 연구 메모 생성과 마나 환급, 영웅 공격을 해결한다', () => {
  const chapter = TUTORIAL_CHAPTERS[1]
  let state = createTrainingBattle(chapter)

  assert.equal(state.players[1].board[2].health, 2)
  for (const step of chapter.steps) {
    const actions = options(state, step)

    assert.equal(actions.length, 1)
    state = applyBattleAction(state, 0, actions[0])
  }
  assert.equal(state.players[1].board[2], null)
  assert.deepEqual(state.players[0].hand.map(card => card.cardId), ['tower-research-note'])
  assert.equal(state.players[0].mana, 1)
  assert.equal(state.players[1].health, 19)
})

test('승리 계산 훈련은 어느 아군을 강화하든 두 공격 순서 모두 두 번째 공격에서 승리한다', () => {
  const chapter = TUTORIAL_CHAPTERS[2]
  const state = createTrainingBattle(chapter)
  const buffs = options(state, chapter.steps[0])

  assert.equal(buffs.length, 2)
  for (const buff of buffs) {
    const buffed = applyBattleAction(state, 0, buff)
    const attacks = options(buffed, chapter.steps[1])

    assert.equal(attacks.length, 2)
    for (const first of attacks) {
      const remaining = applyBattleAction(buffed, 0, first)
      const last = options(remaining, chapter.steps[1])

      assert.equal(remaining.result, null)
      assert.equal(last.length, 1)
      assert.equal(applyBattleAction(remaining, 0, last[0]).result.winner, 0)
    }
  }
})

test('재훈련은 완료 수를 중복 집계하지 않고 다음 미완료 장을 안내한다', () => {
  const combat = finishChapter(emptyProgress(), 'combat')
  const mana = finishChapter(finishChapter(combat, 'combat'), 'mana')
  const complete = finishChapter(mana, 'lethal')

  assert.deepEqual(combat.completed, ['combat'])
  assert.equal(combat.currentChapter, 'mana')
  assert.equal(mana.currentChapter, 'lethal')
  assert.equal(complete.completed.length, 3)
  assert.ok(complete.completedAt)
})
