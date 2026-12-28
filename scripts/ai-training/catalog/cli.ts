import { existsSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { CATALOG, CATALOG_VERSION, checkPolicies, openCatalog, storePath } from './database.ts'
import { SEARCH_KEYS, policies, search, selection, stats } from './search.ts'

const COMMAND = {
  IMPORT: 'import', COMPARISONS: 'comparisons', STATS: 'stats', SEARCH: 'search', EXPORT: 'export', CHECK: 'check',
  LEAGUE: 'league', MIGRATE: 'migrate', POLICIES: 'policies',
}
const HELP = `npm run ai:catalog -- <command> [--db file]
  import <selfplay folder> [...]
  league <league archive> [...] [--smoke --db separate-test.sqlite]
  migrate [--restore-steps]
  policies
  comparisons <unpacked self-play batch>
  comparisons <previous> <positions> <labels>
  stats [filters]
  search [filters] [--limit 20]
  export <DAE folder> <new selection.json> [filters]
  check
Filters: ${SEARCH_KEYS.map(key => '--' + key).join(' ')}`

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  ...Object.fromEntries(SEARCH_KEYS.map(key => [key, { type: 'string' as const }])),
  db: { type: 'string', default: CATALOG }, limit: { type: 'string' }, help: { type: 'boolean' }, smoke: { type: 'boolean' },
  'restore-steps': { type: 'boolean' },
} })
const [command, ...paths] = positionals
const { db: file, limit, help, smoke, 'restore-steps': restoreSteps, ...filters } = values

async function main() {
  if (help || !command) return console.log(HELP)
  const league = command === COMMAND.LEAGUE
  const creating = command === COMMAND.IMPORT || league
  const comparing = command === COMMAND.COMPARISONS
  const migrate = command === COMMAND.MIGRATE
  const arity = creating ? paths.length > 0 : comparing ? [1, 3].includes(paths.length)
    : paths.length === (command === COMMAND.EXPORT ? 2 : 0)
  if (!arity || !file || (limit && command !== COMMAND.SEARCH) || (restoreSteps && !migrate) ||
    (smoke && (!league || storePath(file) === CATALOG)) ||
    ((creating || comparing || migrate || command === COMMAND.CHECK || command === COMMAND.POLICIES) &&
      Object.keys(filters).length)) throw new Error(HELP)
  if (migrate && !existsSync(file)) throw new Error('Missing catalog: ' + file)
  const db = openCatalog(file, !creating && !comparing && !migrate)
  try {
    if (migrate) {
      checkPolicies(db)
      console.log('Catalog schema', CATALOG_VERSION, file)
      if (restoreSteps) console.log((await import('./automatic.ts')).restoreSteps(db))
    } else if (league) {
      const { importLeague } = await import('./league.ts')
      for (const folder of paths) console.log(await importLeague(db, folder, smoke))
    } else if (creating) {
      const { importSelfplay } = await import('./selfplay.ts')
      for (const folder of paths) console.log(await importSelfplay(db, folder))
    } else if (comparing && paths.length === 1) {
      const { importBatchComparisons } = await import('./batchComparisons.ts')
      console.log(await importBatchComparisons(db, paths[0]))
    } else if (comparing) {
      const { importComparisons } = await import('./comparisons.ts')
      console.log(await importComparisons(db, paths[0], paths[1], paths[2]))
    } else if (command === COMMAND.POLICIES) {
      for (const row of policies(db)) console.log(JSON.stringify(row))
    } else if (command === COMMAND.STATS) {
      console.table(stats(db, filters))
    } else if (command === COMMAND.SEARCH) {
      for (const row of search(db, filters, limit)) console.log(JSON.stringify(row))
    } else if (command === COMMAND.EXPORT) {
      const selected = selection(db, paths[0], filters)
      writeFileSync(paths[1], JSON.stringify(selected, null, 2) + '\n', { flag: 'wx' })
      console.log(selected.seeds.length, 'training fixtures saved in', paths[1])
    } else if (command === COMMAND.CHECK) {
      const integrity = db.prepare('PRAGMA integrity_check').get()
      const violation = db.prepare('PRAGMA foreign_key_check').get()
      if (violation || integrity?.integrity_check !== 'ok') throw new Error(JSON.stringify({ integrity, violation }))
      checkPolicies(db)
      console.log('SQLite integrity, foreign keys and policy links OK')
    } else {
      throw new Error(HELP)
    }
  } finally {
    db.close()
  }
}

await main()
