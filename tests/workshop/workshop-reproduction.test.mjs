import assert from 'node:assert/strict'
import test from 'node:test'
import { auditCard, auditWorkshop } from '../../scripts/workshop/audit.mjs'
import { officialCards } from '../../src/data/cards/index.ts'
import { getGameText } from '../../src/locales/index.ts'
import knownGaps from './known-gaps.json' with { type: 'json' }

test('공식 카드의 원본 없는 복원, 공방 검증, 입력란 누락을 카드와 필드별로 추적한다', async () => {
  const { total, gaps } = await auditWorkshop()

  assert.equal(total, officialCards.length)
  // Remove resolved paths from the baseline. New gaps must be fixed, not automatically accepted.
  for (const id of new Set([...Object.keys(gaps), ...Object.keys(knownGaps)])) {
    assert.deepEqual(gaps[id], knownGaps[id], `${id} 공방 지원 범위 변경. npm run check:workshop 으로 세부 항목을 확인하세요.`)
  }
})

test('원본에만 있는 전투 규칙은 편집 후 그대로 보존되어도 재현으로 인정하지 않는다', () => {
  const original = officialCards.find(card => card.effects.length && !knownGaps[card.id])
  const card = { ...original, unrepresentedBattleRule: true }
  const result = auditCard(card, getGameText(), () => [])

  assert.deepEqual(result.changed, ['unrepresentedBattleRule'])
})
