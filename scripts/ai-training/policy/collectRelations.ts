import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENTITY_COLUMNS, RELATION_COLUMNS } from './entities.ts'
import { probeCards, probeRelation, probeState, relationQueries } from './relationProbe.ts'
import { RELATION_OPTION } from './relations.ts'

const [directory] = process.argv.slice(2).filter(arg => arg !== RELATION_OPTION)
const columns = process.argv.includes(RELATION_OPTION) ? RELATION_COLUMNS : ENTITY_COLUMNS
if (!directory) throw new Error('Expected new relation dataset directory')
const queries = [...relationQueries()]
const tags = [...new Set(queries.flatMap(q => q.tag ? [q.tag] : []))].sort()
const base = probeState()
const rows = []
const pairs = new Map<string, number>()
const decisions = new Map<string, number>()

function index(table: Map<string, number>, values: unknown) {
  const key = JSON.stringify(values)
  if (!table.has(key)) table.set(key, table.size)

  return table.get(key)!
}

for (const query of queries) {
  const { source, kind, zone } = query
  for (const card of probeCards) {
    const sample = probeRelation(base, query, card, columns)
    if (!sample) continue
    const { pair, decision, label } = sample

    rows.push({
      source: source.id, target: card.id, kind, zone, label, filtered: !!query.tag,
      pair: index(pairs, pair), decision: index(decisions, decision),
    })
  }
}

// Static attributes on each side, without the result of matching the two cards.
const attributes = Object.fromEntries(probeCards.map(card => [card.id, tags.map(tag => Number(card.tags.includes(tag)))]))
const filters = Object.fromEntries(probeCards.map(card => [card.id, tags.map(tag =>
  Number(queries.some(query => query.source === card && query.tag === tag)))]))
const data = { columns, tags, attributes, filters, pairs: [...pairs.keys()].map(key => JSON.parse(key)), rows }

mkdirSync(directory)
writeFileSync(join(directory, 'relations.json'), JSON.stringify(data))
console.log({ cards: probeCards.length, queries: queries.length, pairs: pairs.size, decisions: decisions.size, rows: rows.length, tags })
