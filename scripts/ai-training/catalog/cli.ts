import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { CATALOG, openCatalog } from './database.ts'
import { SEARCH_KEYS, search, selection, stats } from './search.ts'

const COMMAND = {
  IMPORT: 'import', COMPARISONS: 'comparisons', STATS: 'stats', SEARCH: 'search', EXPORT: 'export', CHECK: 'check',
}
const HELP = `npm run ai:catalog -- <command> [--db file]
  import <selfplay folder> [...]
  comparisons <previous> <positions> <labels>
  stats [filters]
  search [filters] [--limit 20]
  export <DAE folder> <new selection.json> [filters]
  check
Filters: ${SEARCH_KEYS.map(key => '--' + key).join(' ')}`

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  ...Object.fromEntries(SEARCH_KEYS.map(key => [key, { type: 'string' as const }])),
  db: { type: 'string', default: CATALOG }, limit: { type: 'string' }, help: { type: 'boolean' },
} })
const [command, ...paths] = positionals
const { db: file, limit, help, ...filters } = values

async function main() {
  if (help || !command) return console.log(HELP)
  const creating = command === COMMAND.IMPORT
  const comparing = command === COMMAND.COMPARISONS
  const arity = creating ? paths.length > 0 : paths.length === (comparing ? 3 : command === COMMAND.EXPORT ? 2 : 0)
  if (!arity || (limit && command !== COMMAND.SEARCH) ||
    ((creating || comparing || command === COMMAND.CHECK) && Object.keys(filters).length)) throw new Error(HELP)
  const db = openCatalog(file, !creating && !comparing)
  try {
    if (creating) {
      const { importSelfplay } = await import('./selfplay.ts')
      for (const folder of paths) console.log(await importSelfplay(db, folder))
    } else if (comparing) {
      const { importComparisons } = await import('./comparisons.ts')
      console.log(await importComparisons(db, paths[0], paths[1], paths[2]))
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
      console.log('SQLite integrity and foreign keys OK')
    } else {
      throw new Error(HELP)
    }
  } finally {
    db.close()
  }
}

await main()
