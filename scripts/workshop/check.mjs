import { parseArgs } from 'node:util'
import { getGameText } from '../../src/locales/index.ts'
import { auditWorkshop } from './audit.mjs'

const { values } = parseArgs({ options: { json: { type: 'boolean' }, strict: { type: 'boolean' } } })
const { total, gaps } = await auditWorkshop()
const incomplete = Object.entries(gaps)
const labels = { changed: '원본 없이 복원 시 차이', invalid: '공방 검증 실패', missing: '입력란 미반응' }

if (values.json) console.log(JSON.stringify({ total, gaps }, null, 2))
else {
  const text = getGameText()

  console.log(`공식 카드 ${total}종 중 ${incomplete.length}종에서 확인 필요 (항목 간 중복 포함)`)
  for (const [key, label] of Object.entries(labels)) {
    const rows = incomplete.filter(([, issues]) => issues[key])

    console.log(`\n${label} ${rows.length}종`)
    for (const [id, issues] of rows) console.log(`  ${text.cards[id].name} (${id})  ${issues[key].join(', ')}`)
  }
}

if (values.strict && incomplete.length) process.exitCode = 1
