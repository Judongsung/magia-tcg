import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { EXPERIMENT, storePath } from './database.ts'

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 1000
const PERSPECTIVE = { FIRST: 'first', SECOND: 'second' }
const TIMING = { ACTIVE: 'active', REACTION: 'reaction' }
const SELECTION = 'dae-training-seeds-v1'
const TEXT = {
  deck: 'deck', opponent: 'opponent', hero: 'hero', faction: 'faction', action: 'action',
  card: 'card_id', tier: 'tier', result: 'result', split: 'split', reason: 'reason',
  'target-card': 'target_card', folder: 'folder', actor: 'actor', 'opponent-ai': 'opponent_ai',
}
const ZONES = { hand: 'hand', board: 'board', 'enemy-board': 'enemy_board', graveyard: 'graveyard', exile: 'exile' }
const RANGE = {
  'from-turn': 'own_turn>=', 'to-turn': 'own_turn<=', 'max-health': 'health<=',
  'max-deck': 'deck_left<=', 'max-mana': 'mana<=', 'min-turns': 'turns>=',
  'policy-id': 'policy_id=', 'opponent-policy-id': 'opponent_policy_id=',
}
const TRIAL = {
  proposer: 'proposer', 'follow-actor': 'follow_actor', 'follow-opponent': 'follow_opponent',
  'proposer-policy-id': 'proposer_policy_id', 'follow-actor-policy-id': 'follow_actor_policy_id',
  'follow-opponent-policy-id': 'follow_opponent_policy_id',
}
const EXTRA = ['kind', 'tag', 'seat', 'timing'] as const
type Filters = Partial<Record<keyof typeof TEXT | keyof typeof ZONES | keyof typeof RANGE |
  keyof typeof TRIAL | typeof EXTRA[number], string>>

export const SEARCH_KEYS = [...Object.keys(TEXT), ...Object.keys(ZONES), ...Object.keys(RANGE),
  ...Object.keys(TRIAL), ...EXTRA]

function integer(text: string) {
  const value = Number(text)
  if (!text.trim() || !Number.isSafeInteger(value) || value < 0) throw new Error('Expected a nonnegative integer: ' + text)

  return value
}

// Only fixed SQL fragments are interpolated. All user values are bound parameters.
function query(filters: Filters, limited = false) {
  const conditions = ['part.experiment=?']
  const params: SQLInputValue[] = [EXPERIMENT]
  const add = (condition: string, value: SQLInputValue) => {
    conditions.push(condition)
    params.push(value)
  }

  for (const [key, field] of Object.entries(TEXT)) {
    const value = filters[key as keyof typeof TEXT]
    if (value !== undefined) add(field + '=?', value)
  }
  for (const [key, condition] of Object.entries(RANGE)) {
    const value = filters[key as keyof typeof RANGE]
    if (value !== undefined) add(condition + '?', integer(value))
  }
  if (filters.seat !== undefined) {
    if (filters.seat !== PERSPECTIVE.FIRST && filters.seat !== PERSPECTIVE.SECOND) throw new Error('Expected first or second')
    add('goes_first=?', Number(filters.seat === PERSPECTIVE.FIRST))
  }
  if (filters.timing !== undefined) {
    if (filters.timing !== TIMING.ACTIVE && filters.timing !== TIMING.REACTION) throw new Error('Expected active or reaction')
    add('off_turn=?', Number(filters.timing === TIMING.REACTION))
  }
  for (const [key, zone] of Object.entries(ZONES)) {
    const card = filters[key as keyof typeof ZONES]
    if (card !== undefined) add(`EXISTS (SELECT 1 FROM zone_cards z JOIN card_states c ON c.id=z.card_state_id
      WHERE z.zone_id=d.${zone} AND c.card_id=?)`, card)
  }
  const trial = Object.entries(TRIAL).filter(([key]) => filters[key as keyof typeof TRIAL] !== undefined)
  if (filters.kind !== undefined || filters.tag !== undefined || trial.length) {
    const terms = []
    if (filters.kind !== undefined) {
      terms.push('cmp.kind=?')
      params.push(filters.kind)
    }
    if (filters.tag !== undefined) {
      terms.push('EXISTS (SELECT 1 FROM comparison_tags ct WHERE ct.comparison_id=cmp.id AND ct.tag=?)')
      params.push(filters.tag)
    }
    if (trial.length) {
      // Both follow-up filters must match a single repeat of this same comparison.
      const parts = []
      if (trial.some(([, field]) => field.startsWith('follow_'))) parts.push('t.round>0')
      for (const [key, field] of trial) {
        const value = filters[key as keyof typeof TRIAL]!
        parts.push('t.' + field + '=?')
        params.push(field.endsWith('_id') ? integer(value) : value)
      }
      terms.push('cmp.id IN (SELECT t.comparison_id FROM trial_search t WHERE ' + parts.join(' AND ') + ')')
    }
    conditions.push('d.id IN (SELECT cmp.decision_id FROM comparisons cmp WHERE ' + terms.join(' AND ') + ')')
  }

  // Let a limited lookup stop at the first matching decision IDs. Starting with
  // partitions would sort the entire corpus before returning even a single row.
  const join = limited ? 'CROSS JOIN' : 'JOIN'

  return { sql: 'FROM decision_search d ' + join + ' partitions part USING(fixture_id) WHERE ' + conditions.join(' AND '), params }
}

export function search(db: DatabaseSync, filters: Filters, limit = String(DEFAULT_LIMIT)) {
  const n = integer(limit)
  if (n < 1 || n > MAX_LIMIT) throw new Error('Expected a limit between 1 and ' + MAX_LIMIT)
  const { sql, params } = query(filters, true)
  const fields = `d.id,folder,d.dataset_id,d.match_id,source_match,seed,split,step,turn,own_turn,off_turn,goes_first,deck,opponent,
    actor,policy_id,opponent_ai,opponent_policy_id,health,enemy_health,mana,deck_left,action,card_id,slot,target,target_card,
    picked_top,probability,result`

  return db.prepare(`SELECT ${fields} ${sql} ORDER BY d.id LIMIT ?`).all(...params, n)
}

export function policies(db: DatabaseSync) {
  return db.prepare(`SELECT p.id, a.alias, p.kind, p.fingerprint, p.model_hash, p.head_hash, p.search, p.previews,
    count(*) AS datasets FROM policies p JOIN dataset_players a ON a.policy_id=p.id
    GROUP BY p.id,a.alias ORDER BY p.id,a.alias`).all()
}

export function stats(db: DatabaseSync, filters: Filters) {
  const { sql, params } = query(filters)

  return db.prepare(`SELECT split,tier,goes_first,count(DISTINCT fixture_id) fixtures,count(DISTINCT match_id) games,
    count(*) decisions FROM (SELECT d.fixture_id,d.tier,d.goes_first,d.match_id,part.split ${sql})
    GROUP BY split,tier,goes_first ORDER BY split,tier,goes_first DESC`).all(...params)
}

// Filter on decision properties, but always retain both full games. DAE validation stays untouched.
export function selection(db: DatabaseSync, folder: string, filters: Filters) {
  if (filters.split !== undefined && filters.split !== TRAINING_SPLIT.TRAIN) {
    throw new Error('Only training fixtures can be exported')
  }
  const archive = db.prepare('SELECT id,digest FROM archives WHERE folder=?').get(storePath(folder))
  if (!archive) throw new Error('Link the DAE archive first: ' + folder)
  const { sql, params } = query({ ...filters, split: TRAINING_SPLIT.TRAIN })
  const selected = db.prepare(`SELECT DISTINCT d.seed ${sql} AND EXISTS (
    SELECT 1 FROM game_rows r WHERE r.archive_id=? AND r.match_id=d.match_id) ORDER BY d.seed`)
  const seeds = selected.all(...params, archive.id).map(row => row.seed)
  if (!seeds.length) throw new Error('No matching training fixtures')

  return { format: SELECTION, archive: archive.digest, filters, seeds }
}
