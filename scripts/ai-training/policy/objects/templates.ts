import { officialCards } from '../../../../src/catalog/cards/index.ts'
import { EFFECT } from '../../../../src/constants/cards/effects.ts'
import { eligibleDiscovery } from '../../../../src/game/battle/effects/cards/discoverCard.ts'
import type { CardDefinition, CardEffect } from '../../../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../../../src/game/heroes/definition.ts'
import { DEFINITION_KIND as KIND, OBJECT_VERSION, rulesOf, type DefinitionTable, type TemplateReference } from '../definitions.ts'

const DEPTH = 2
const OMIT = new Set(['textKey', 'discoveryOrder'])
const REFERENCE = /(?:^cardIds?$|CardIds?$|^nextProjectId$|^evolvesOnDeathTo$)/
const EFFECTS = 'effects'
const ORDERED = new Set([EFFECTS, 'options', 'branches', 'fromZones', 'conditions'])
const ID = 'id'
const LOCAL_IDS = new Set([ID, 'choiceId', 'oncePerGameKey'])
const EXCLUDE = 'excludeCardId'
type Fields = Map<string, number>
type Rule = Record<string, unknown>
type Clause = { fields: Fields; targets: TemplateReference[] }

function add(fields: Fields, path: string, value = 1) {
  fields.set(path, (fields.get(path) ?? 0) + value)
}

function number(fields: Fields, path: string, value: number) {
  if (!Number.isFinite(value)) throw new Error('Invalid rule number at ' + path)
  add(fields, path + '/present')
  add(fields, path, Math.sign(value) * Math.log1p(Math.abs(value)))
}

function poolSummary(fields: Fields, effect: CardEffect, pool: readonly CardDefinition[]) {
  const choices = pool.filter(card => eligibleDiscovery(card, effect))
  number(fields, 'pool/count', choices.length)
  if (!choices.length) add(fields, 'pool/empty')
  for (const card of choices) {
    for (const key of ['cost', 'attack', 'health'] as const) add(fields, 'pool/' + key, (card[key] ?? 0) / choices.length)
    for (const tag of card.tags ?? []) add(fields, 'pool/tag/' + tag, 1 / choices.length)
    add(fields, 'pool/type/' + card.type, 1 / choices.length)
  }
}

// Object-valued array members get a shared field vocabulary, but separate nonlinear
// projections. A parent effect and its nested conditions share their scope markers.
function clauses(rules: Rule, ids: Set<string>, pool: readonly CardDefinition[], literal: boolean) {
  const result: Clause[] = []
  function group(rule: Rule, context: Fields, siblings: Rule[] = []) {
    const fields = new Map(context)
    const targets: TemplateReference[] = []
    result.push({ fields, targets })
    if (rule.type === EFFECT.DISCOVER_CARD) poolSummary(fields, rule as unknown as CardEffect, pool)
    function visit(value: unknown, path: string, key: string) {
      if (Array.isArray(value)) {
        number(fields, path + '/size', value.length)
        for (const [i, item] of value.entries()) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const nested = new Map(context)
            add(nested, 'scope/' + path)
            if (rule.type) add(nested, 'parent/' + rule.type)
            if (rule.trigger) add(nested, 'trigger/' + rule.trigger)
            number(nested, 'order/' + path, i + 1)
            group(item, nested, key === EFFECTS ? value : siblings)
          } else visit(item, ORDERED.has(key) ? path + '/' + i : path, key)
        }
      } else if (value && typeof value === 'object') {
        const entries = Object.entries(value)
        if (!entries.length) add(fields, path + '/empty')
        for (const [name, child] of entries) {
          if (!OMIT.has(name)) visit(child, path + '/' + name, name)
        }
      } else if (typeof value === 'number') {
        number(fields, path, value)
        if (key === 'resultIndex') {
          const producer = siblings[value]
          if (!producer) throw new Error('Missing result producer at ' + path)
          add(fields, path + '/producer/' + producer.type)
        }
      } else if (typeof value === 'string' && REFERENCE.test(key)) {
        if (!ids.has(value)) throw new Error('Unresolved card reference ' + value)
        add(fields, path + '/reference')
        targets.push({ id: value, effect: typeof rule.type === 'string' ? rule.type : undefined,
          side: typeof rule.side === 'string' ? rule.side : undefined, exclude: key === EXCLUDE })
        if (literal) add(fields, path + '=' + value)
      } else if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        const omit = !literal && typeof value === 'string' && (LOCAL_IDS.has(key) || ids.has(value))
        add(fields, omit ? path + '/key' : path + '=' + JSON.stringify(value))
      } else throw new Error('Invalid rule field at ' + path)
    }
    visit(rule, '', '')
  }
  group(rules, new Map())

  return result
}

export function objectTable(cards: Iterable<CardDefinition>, heroes: Iterable<HeroDefinition>, literalIds: boolean,
  pool: readonly CardDefinition[] = officialCards): DefinitionTable {
  const all = [...cards]
  const ids = new Set(all.map(card => card.id))
  const records: DefinitionTable['records'] = []
  const groups: Clause[][] = []
  const byCard = new Map<string, number>()
  for (const [kind, definitions] of [[KIND.CARD, all], [KIND.HERO, heroes]] as const) {
    const seen = new Set<string>()
    for (const definition of definitions) {
      const id = definition.id
      if (!id || seen.has(id)) throw new Error('Invalid or duplicate ' + kind + ' ID: ' + id)
      seen.add(id)
      if (kind === KIND.CARD) byCard.set(id, records.length)
      const rules = structuredClone(rulesOf(definition))
      const parts = clauses(rules, ids, pool, literalIds)
      add(parts[0].fields, kind)
      if (literalIds) add(parts[0].fields, kind + '/' + id)
      groups.push(parts)
      records.push({ kind, id, rules, features: [], references: parts.flatMap(p => p.targets) })
    }
  }
  const columns = new Map<string, number>()
  const parts: NonNullable<DefinitionTable['parts']> = []
  const indices = new Map<string, number>()
  function encode(fields: Fields) {
    const key = JSON.stringify([...fields].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
    const known = indices.get(key)
    if (known !== undefined) return known
    indices.set(key, parts.length)
    return parts.push([...fields].map(([name, value]) => {
      if (!columns.has(name)) columns.set(name, columns.size)
      return [columns.get(name)!, value]
    })) - 1
  }
  for (const [index, record] of records.entries()) {
    const mix = new Map<number, number>()
    function expand(i: number, depth: number, context?: Fields) {
      const weight = 1 / (2 ** depth * Math.sqrt(groups[i].length))
      for (const part of groups[i]) {
        const fields = new Map(part.fields)
        if (context) {
          add(fields, 'hop/' + depth)
          for (const [key, value] of context) add(fields, 'via/' + key, value)
        }
        const id = encode(fields)
        mix.set(id, (mix.get(id) ?? 0) + weight)
        if (depth < DEPTH) for (const target of part.targets) expand(byCard.get(target.id)!, depth + 1, part.fields)
      }
    }
    expand(index, 0)
    record.features = [...mix]
  }

  return { version: OBJECT_VERSION, literalIds, columns: [...columns.keys()], records, parts }
}
