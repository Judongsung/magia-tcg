import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { auditRun } from './audit.ts'
import { summarize } from './summary.ts'

const root = process.argv[2]
if (!root) throw new Error('Usage: npm run ai:audit -- <comparison-directory>')

const results = summarize(root, await auditRun(root))

writeFileSync(join(root, 'summary.json'), JSON.stringify(results, null, 2))
console.table(results.groups.all)
console.table(Object.fromEntries(Object.entries(results.performance).map(([name, stats]) => [name, stats.all])))
