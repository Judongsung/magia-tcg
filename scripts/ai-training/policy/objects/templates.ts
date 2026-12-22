import { officialCards } from '../../../../src/catalog/cards/index.ts'
import { EFFECT, EFFECT_SIDE, EFFECT_TARGET as TARGET } from '../../../../src/constants/cards/effects.ts'
import { eligibleDiscovery } from '../../../../src/game/battle/effects/cards/discoverCard.ts'
import { eligibleRandomCard } from '../../../../src/game/battle/effects/creation/createRandomCard.ts'
import { OMITTED_FIELDS, targetBindings } from './keys.ts'
import type { CardDefinition, CardEffect } from '../../../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../../../src/game/heroes/definition.ts'
import { DEFINITION_KIND as KIND, OBJECT_VERSION, rulesOf, type DefinitionTable, type TemplateReference, type OptionDefinition } from '../definitions.ts'

const DEPTH = 2
const POOL_PREFIX = 'pool/'
const ROLE_FIELD = /^(?:scope|order|parent|trigger|slot|reference)\/|^\/(?:type|trigger|target|side)=/
const ENEMY_TARGETS = new Set<string>([TARGET.CHOSEN_ENEMY_UNIT, TARGET.CHOSEN_ANY_ENEMY_UNIT, TARGET.ENEMY_UNITS,
  TARGET.CHOSEN_ENEMY, TARGET.RANDOM_ENEMY_UNIT, TARGET.RANDOM_ENEMY, TARGET.ENEMY_EQUIPMENT, TARGET.WEAKER_ENEMY_UNITS,
  TARGET.CHOSEN_WEAKER_ENEMY_UNIT, TARGET.POISONED_ENEMY, TARGET.CONNECTED_ENEMY, TARGET.ENEMY_OR_DAMAGED_HERO,
  TARGET.FACING_ENEMY_UNIT, TARGET.ENEMIES_FACING_ALLIES, TARGET.ENEMY_FACING_ATTACKER])
const REFERENCE = /(?:^cardIds?$|CardIds?$|^nextProjectId$|^evolvesOnDeathTo$)/
const EFFECTS = 'effects'
const ORDERED = new Set([EFFECTS, 'options', 'branches', 'fromZones', 'conditions'])
const OPTIONS = 'options'
const ONCE = 'oncePerGameKey'
const LOCAL_IDS = new Set(['id', 'choiceId', ONCE])
const EXCLUDE = 'excludeCardId'
const PROJECT_CARD = '/project/cardId'
const EQUIP_FILTER = '/equip/filter/'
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

function poolSummary(fields: Fields, choices: CardDefinition[]) {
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
function clauses(rules: Rule, all: CardDefinition[], ids: Set<string>, pool: readonly CardDefinition[], literal: boolean) {
  const result: Clause[] = []
  const options: { choice: string; id: string; order: number; parts: Clause[] }[] = []
  const onceKeys: string[] = []
  const binding = targetBindings()
  function group(rule: Rule, context: Fields, depth: number, siblings: Rule[] = []) {
    const fields = new Map(context)
    const targets: TemplateReference[] = []
    result.push({ fields, targets })
    if (rule.type === EFFECT.DISCOVER_CARD) poolSummary(fields, pool.filter(c => eligibleDiscovery(c, rule as CardEffect)))
    if (rule.type === EFFECT.CREATE_RANDOM_CARD) poolSummary(fields, all.filter(c => eligibleRandomCard(c, rule as CardEffect)))
    function visit(value: unknown, path: string, key: string) {
      if (Array.isArray(value)) {
        number(fields, path + '/size', value.length)
        for (const [i, item] of value.entries()) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const nested = new Map(context)
            const scope = depth + path
            add(nested, 'scope/' + scope)
            if (rule.type) add(nested, 'parent/' + scope + '/' + rule.type)
            if (rule.trigger) add(nested, 'trigger/' + scope + '/' + rule.trigger)
            if (typeof rule.slot === 'number') number(nested, 'slot/' + scope, rule.slot)
            number(nested, 'order/' + scope, i + 1)
            const first = result.length
            group(item, nested, depth + 1, key === EFFECTS ? value : siblings)
            if (key === OPTIONS && typeof rule.choiceId === 'string') {
              options.push({ choice: rule.choiceId, id: item.id, order: i + 1, parts: result.slice(first) })
            }
          } else visit(item, ORDERED.has(key) ? path + '/' + i : path, key)
        }
      } else if (value && typeof value === 'object') {
        const entries = Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        if (!entries.length) add(fields, path + '/empty')
        for (const [name, child] of entries) {
          if (!OMITTED_FIELDS.has(name)) visit(binding(name, child) ?? child, path + '/' + name, name)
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
        const target = path.startsWith(EQUIP_FILTER) ? (rule.equip as CardDefinition['equip'])?.target : rule.target
        const enemyFilter = typeof target === 'string' && ENEMY_TARGETS.has(target)
          && (path.startsWith('/filter/') || path.startsWith(EQUIP_FILTER))
        const declared = path === PROJECT_CARD ? (rule.project as CardDefinition['project'])?.statSide : rule.side
        const side = enemyFilter ? EFFECT_SIDE.ENEMY : typeof declared === 'string' ? declared : undefined
        targets.push({ id: value, path, effect: typeof rule.type === 'string' ? rule.type : undefined,
          side, exclude: key === EXCLUDE })
        if (literal) add(fields, path + '=' + value)
      } else if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        if (key === ONCE && typeof value === 'string') onceKeys.push(value)
        const omit = typeof value === 'string' && (LOCAL_IDS.has(key) || (!literal && ids.has(value)))
        add(fields, omit ? path + '/key' : path + '=' + JSON.stringify(value))
      } else throw new Error('Invalid rule field at ' + path)
    }
    visit(rule, '', '')
  }
  group(rules, new Map(), 0)

  return { parts: result, onceKeys, options }
}

export function objectTable(cards: Iterable<CardDefinition>, heroes: Iterable<HeroDefinition>, literalIds: boolean,
  pool: readonly CardDefinition[] = officialCards): DefinitionTable {
  const all = [...cards]
  const ids = new Set(all.map(card => card.id))
  const records: DefinitionTable['records'] = []
  const options: OptionDefinition[] = []
  const optionGroups: Clause[][] = []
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
      const { parts, onceKeys, options: choices } = clauses(rules, all, ids, pool, literalIds)
      add(parts[0].fields, kind)
      if (literalIds) add(parts[0].fields, kind + '/' + id)
      groups.push(parts)
      const source = records.push({ kind, id, rules, features: [], references: parts.flatMap(p => p.targets), onceKeys })
      for (const { parts: group, ...choice } of choices) {
        optionGroups.push(group)
        options.push({ source, ...choice, features: [], references: group.flatMap(p => p.targets) })
      }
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
  groups.push(...optionGroups)
  for (const [index, record] of [...records, ...options].entries()) {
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
        if (depth >= DEPTH) continue
        for (const target of part.targets) {
          // An exclusion is a predicate, not another card to generate. Keep
          // the role edge but never unfold self-excluding discovery pools.
          if (target.exclude && byCard.get(target.id) === i) continue
          const parent = new Map<string, number>()
          for (const [key, value] of part.fields) {
            if (!key.startsWith(POOL_PREFIX)) parent.set(key, value)
          }
          if (context) {
            for (const [key, value] of context) {
              if (ROLE_FIELD.test(key)) parent.set('via/' + key, value)
            }
          }
          add(parent, 'reference/' + target.path)
          expand(byCard.get(target.id)!, depth + 1, parent)
        }
      }
    }
    expand(index, 0)
    record.features = [...mix]
  }

  return { version: OBJECT_VERSION, literalIds, columns: [...columns.keys()], records, options, parts }
}
