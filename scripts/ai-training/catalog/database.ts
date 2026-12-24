import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

export const CATALOG = 'datasets/catalog.sqlite'
export const EXPERIMENT = 'dae'
const APPLICATION_ID = 0x4d544347
const VERSION = 1

export function transaction<T>(db: DatabaseSync, work: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')

    return result
  } catch (cause) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw cause
  }
}

export function openCatalog(file: string, readOnly = false) {
  if (!readOnly) mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { readOnly, enableForeignKeyConstraints: true })

  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA cache_size=-65536')
    const app = db.prepare('PRAGMA application_id').get()!.application_id

    if (!readOnly && !app && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
      transaction(db, () => {
        db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
        db.exec(`PRAGMA application_id=${APPLICATION_ID}; PRAGMA user_version=${VERSION}`)
      })
    } else if (app !== APPLICATION_ID || db.prepare('PRAGMA user_version').get()!.user_version !== VERSION) {
      throw new Error('Not a supported training catalog: ' + file)
    }

    return db
  } catch (cause) {
    db.close()
    throw cause
  }
}

export function storePath(folder: string) {
  return relative(resolve('.'), resolve(folder)).split(sep).join('/')
}

export function insert(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)

  return (...values: SQLInputValue[]) => Number(statement.run(...values).lastInsertRowid)
}
