import { buildDataset } from './dataset.ts'
import { DATASETS } from './extract.ts'

const TURN_FLAG = '--turn-end'
const directories = process.argv.slice(2)
const turnEnd = directories[0] === TURN_FLAG
if (turnEnd) directories.shift()

if (!directories.length) {
  console.error('사용법: npm run ai:extract -- [--turn-end] <시뮬레이션 실행 폴더> [추가 실행 폴더 ...]')
  process.exitCode = 1
} else {
  const { output, report } = await buildDataset(directories, undefined, turnEnd ? DATASETS.TURN : DATASETS.ALL)

  console.log('저장 위치', output)
  console.log(`검증 ${report.games}경기 · 중복 ${report.duplicates}경기 · 특징 ${report.dimension}개`)
  console.table(report.splits)
}
