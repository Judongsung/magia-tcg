import assert from 'node:assert/strict'
import test from 'node:test'
import { STAT } from '../../src/constants/battle/stats.ts'
import { officialCards } from '../../src/catalog/cards/index.ts'
import { cardsById } from '../../src/game/cards/registry.ts'
import { cardProgress } from '../../src/game/battle/cards/cardProgress.ts'
import { healHero } from '../../src/game/battle/combat/damage.ts'
import { startProject, refreshProjects } from '../../src/game/battle/projects/projects.ts'
import { progressText } from '../../src/locales/battleText.ts'
import { getGameText } from '../../src/locales/index.ts'
import { scenario } from '../helpers/scenario.mjs'

const text = getGameText()

test('카드 문구에 조종자별 실제 누적 수치를 표시하고 반복된 조건은 한 번만 표시한다', () => {
  const state = scenario('emp-recruit')
  const [player, enemy] = state.players
  const lines = (id, owner = 0) => cardProgress(cardsById.get(id), state, owner).map(item => progressText(text, id, item))

  assert.deepEqual(lines('bloodline-blood-eclipse'), ['현재 영웅 누적 회복량 0'])
  player.health = player.maxHealth - 4
  healHero(state, 0, 10)
  enemy.stats[STAT.HERO_HEALING] = 7
  assert.deepEqual(lines('bloodline-blood-eclipse'), ['현재 영웅 누적 회복량 4'])
  assert.deepEqual(lines('bloodline-blood-eclipse', 1), ['현재 영웅 누적 회복량 7'])

  player.stats[STAT.ASSOCIATION] = 4
  player.stats[STAT.SPELLS] = 2
  player.statuses.technologyProgress = { stacks: 2, applier: 0 }
  assert.deepEqual(lines('association-review-chief'), ['현재 협회 카드 사용 수 4'])
  assert.deepEqual(lines('tower-analysis'), ['현재 주문 사용 수 2'])
  assert.deepEqual(lines('principia-modular-frame'), ['현재 기술 단계 2'])
  assert.deepEqual(lines('principia-engineer-heart-beat'), ['현재 기술 단계 2'])
  assert.deepEqual(lines('emp-recruit'), [])
  for (const card of officialCards) lines(card.id)
})

test('프로젝트 문구는 착수 이후의 진행도와 소급 적용되는 진행도를 구별한다', () => {
  const state = scenario('emp-recruit')
  const player = state.players[0]
  const project = cardsById.get('tower-grand-thesis')
  const progress = () => cardProgress(project, state, 0)[0]

  player.stats[STAT.SPELLS] = 8
  assert.equal(progress().value, 0)
  startProject(state, 0, { cardId: project.id, instanceId: state.nextInstanceId++ })
  player.stats[STAT.SPELLS] += 2
  refreshProjects(state)
  assert.equal(progress().value, 2)
  assert.equal(progress().goal, project.project.goal)

  player.stats[STAT.TECHNOLOGY] = 2
  assert.equal(cardProgress(cardsById.get('principia-master-plan'), state, 0)[0].value, 2)
})
