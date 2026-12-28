import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { policyRegistry } from './policies.ts'

export const CATALOG = 'datasets/catalog.sqlite'
export const EXPERIMENT = 'dae'
const APPLICATION_ID = 0x4d544347
const LEGACY_VERSION = 1
export const CATALOG_VERSION = 2
const sql = (name: string) => readFileSync(new URL('./' + name + '.sql', import.meta.url), 'utf8')

function create(db: DatabaseSync) {
  db.exec(sql('schema') + sql('policies') + sql('decisions') + sql('views'))
  db.exec(`PRAGMA application_id=${APPLICATION_ID}; PRAGMA user_version=${CATALOG_VERSION}`)
}

// Rebuild the two circularly referenced tables together. Keep every existing row ID
// and check the foreign keys before committing the new layout.
function upgrade(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys=OFF; PRAGMA legacy_alter_table=ON')
  try {
    transaction(db, () => {
      if (db.prepare('PRAGMA user_version').get()!.user_version === CATALOG_VERSION) return
      db.exec(`DROP VIEW decision_search;
        ALTER TABLE seats RENAME TO seats_v1;
        ALTER TABLE decisions RENAME TO decisions_v1;
        ALTER TABLE candidates RENAME TO candidates_v1;`)
      db.exec(sql('policies') + sql('decisions'))
      const policies = policyRegistry(db)
      for (const row of db.prepare('SELECT id, policy_hash FROM datasets').all()) {
        policies.single(Number(row.id), String(row.policy_hash))
      }
      db.exec(`INSERT INTO seats
          SELECT s.fixture_id,s.seat,s.deck_id,p.id FROM seats_v1 s
          JOIN fixtures f ON f.id=s.fixture_id JOIN dataset_players p ON p.dataset_id=f.dataset_id;
        INSERT INTO decisions SELECT * FROM decisions_v1;
        INSERT INTO candidates SELECT * FROM candidates_v1;`)
      const mismatch = db.prepare('SELECT (SELECT count(*) FROM seats) != (SELECT count(*) FROM seats_v1) AS missing').get()
      if (mismatch?.missing) throw new Error('Lost a fixture seat during upgrade')
      db.exec('DROP TABLE candidates_v1; DROP TABLE decisions_v1; DROP TABLE seats_v1')
      db.exec(sql('views'))
      const violation = db.prepare('PRAGMA foreign_key_check').get()
      if (violation) throw new Error('Catalog upgrade aborted: ' + JSON.stringify(violation))
      checkPolicies(db)
      db.exec('PRAGMA user_version=' + CATALOG_VERSION)
    })
  } finally {
    db.exec('PRAGMA legacy_alter_table=OFF; PRAGMA foreign_keys=ON')
  }
}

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
      transaction(db, () => create(db))
    } else {
      const version = db.prepare('PRAGMA user_version').get()!.user_version
      if (app !== APPLICATION_ID || (version !== LEGACY_VERSION && version !== CATALOG_VERSION)) {
        throw new Error('Not a supported training catalog: ' + file)
      }
      if (version === LEGACY_VERSION) {
        if (readOnly) throw new Error('Run ai:catalog migrate before querying the v1 catalog: ' + file)
        upgrade(db)
      }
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

export function checkScope(db: DatabaseSync, smoke: boolean) {
  const conflict = db.prepare(`SELECT 1 FROM datasets d LEFT JOIN league_runs l ON l.dataset_id=d.id
    WHERE coalesce(l.smoke,0)<>? LIMIT 1`).get(Number(smoke))
  if (conflict) throw new Error('Use separate catalogs for smoke and training datasets')
}

export function checkPolicies(db: DatabaseSync) {
  const checks = {
    teacher: `SELECT ds.id FROM datasets ds LEFT JOIN dataset_players a ON a.dataset_id=ds.id AND a.is_teacher=1
      LEFT JOIN policies p ON p.id=a.policy_id WHERE p.model_hash IS NOT ds.policy_hash OR p.head_hash IS NOT NULL`,
    seats: `SELECT f.id FROM fixtures f LEFT JOIN seats s ON s.fixture_id=f.id
      LEFT JOIN dataset_players a ON a.id=s.player_id AND a.dataset_id=f.dataset_id
      GROUP BY f.id HAVING count(a.id)<>2`,
    proposals: `SELECT c.id FROM comparisons c JOIN decisions d ON d.id=c.decision_id
      JOIN matches m ON m.id=d.match_id JOIN fixtures f ON f.id=m.fixture_id
      JOIN league_runs l ON l.dataset_id=f.dataset_id LEFT JOIN league_proposals q ON q.comparison_id=c.id
      LEFT JOIN dataset_players p ON p.id=q.proposer_id AND p.dataset_id=f.dataset_id WHERE p.id IS NULL`,
    repeats: `SELECT comparison_id FROM trial_search WHERE follow_actor IS NULL OR follow_opponent IS NULL`,
  }
  for (const [name, sql] of Object.entries(checks)) {
    const row = db.prepare(sql + ' LIMIT 1').get()
    if (row) throw new Error('Invalid policy link in ' + name + ': ' + JSON.stringify(row))
  }
}

export function insert(db: DatabaseSync, sql: string) {
  const statement = db.prepare(sql)

  return (...values: SQLInputValue[]) => Number(statement.run(...values).lastInsertRowid)
}
