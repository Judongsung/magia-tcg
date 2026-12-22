import type { CardDefinition } from '../../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../../src/game/heroes/definition.ts'

export const DEFINITION_FILE = 'definitions.json'
export const DEFINITION_VERSION = 1
export const OBJECT_VERSION = 3
export const NO_DEFINITION = 0
const KIND = { CARD: 'card', HERO: 'hero' } as const
export { KIND as DEFINITION_KIND }
const FIELD = { NUMBER: 'number', VALUE: 'value', ARRAY: 'array', EMPTY: 'empty', REFERENCE: 'reference' } as const
const PRESENTATION = new Set(['artUrl', 'artCrop', 'portraitUrl', 'portraitCrop'])
const ID = 'id'
const TEXT_KEY = 'textKey'
const CARD_REFERENCE = /(?:^cardIds?$|CardIds?$|^nextProjectId$|^evolvesOnDeathTo$)/
type Definition = CardDefinition | HeroDefinition
type Kind = typeof KIND[keyof typeof KIND]
type Path = (string | number)[]
type SparseRow = [column: number, value: number][]
export type TemplateReference = { id: string; path: string; effect?: string; side?: string; exclude: boolean }
export type OptionDefinition = {
  source: number; choice: string; id: string; order: number; features: SparseRow; references: TemplateReference[]
}

export interface DefinitionTable {
  version: number
  columns: string[]
  literalIds?: boolean
  parts?: SparseRow[]
  options?: OptionDefinition[]
  records: { kind: Kind; id: string; rules: Record<string, unknown>; features: SparseRow; references?: TemplateReference[]; onceKeys?: string[] }[]
}

interface LiveCatalogChecks {
  reference(kind: Kind, id: string, target: string): void
  invalid(kind: Kind, id: string, reason: string): void
}

// The root ID is a join key. Nested IDs, option order and references are part of the rules.
export function rulesOf(definition: Definition) {
  return Object.fromEntries(Object.entries(definition).filter(([k]) => k !== ID && !PRESENTATION.has(k)))
}

// A path is an array, so literal dots, slashes and numeric object keys cannot collide with array indices.
// Keep zero distinct from a missing number. Type and structure are not inferred from the training split.
export function definitionTable(cards: Iterable<CardDefinition>, heroes: Iterable<HeroDefinition>,
  checks?: LiveCatalogChecks): DefinitionTable {
  const columns = new Map<string, number>()
  const records: DefinitionTable['records'] = []
  const byId = new Map<string, Record<string, unknown>>()
  for (const [kind, definitions] of [[KIND.CARD, cards], [KIND.HERO, heroes]] as const) {
    const ids = new Set<string>()
    for (const definition of [...definitions].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
      const id = definition.id
      if (!id || ids.has(id)) throw new Error('Invalid or duplicate ' + kind + ' ID: ' + id)
      ids.add(id)
      // The dataset must own its snapshot even if an editor later mutates a nested effect.
      const rules = structuredClone(rulesOf(definition))
      if (kind === KIND.CARD) byId.set(id, rules)
      records.push({ kind, id, rules, features: [] })
    }
  }
  for (const { kind, id, rules, features } of records) {
    const ancestors = new Set(kind === KIND.CARD ? [id] : [])
    function invalid(reason: string) {
      if (!checks) throw new Error(reason)
      checks.invalid(kind, id, reason)
    }

    function add(key: unknown[], amount = 1) {
      const name = JSON.stringify(key)
      if (!columns.has(name)) columns.set(name, columns.size)
      features.push([columns.get(name)!, amount])
    }
    function visit(value: unknown, path: Path, key: string) {
      if (Array.isArray(value)) {
        add([FIELD.ARRAY, path, value.length])
        for (const [i, child] of value.entries()) visit(child, [...path, i], key)
      } else if (value !== null && typeof value === 'object') {
        const keys = Object.keys(value).filter(k => k !== TEXT_KEY).sort()
        if (!keys.length) add([FIELD.EMPTY, path])
        for (const k of keys) visit((value as Record<string, unknown>)[k], [...path, k], k)
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        add([FIELD.NUMBER, path])
        add([FIELD.VALUE, path], Math.sign(value) * Math.log1p(Math.abs(value)))
      } else if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        add([FIELD.VALUE, path, value])
        if (typeof value !== 'string') return
        const target = byId.get(value)
        if (!target && CARD_REFERENCE.test(key)) {
          checks?.reference(kind, id, value)
          invalid('Unresolved card in ' + id + ': ' + value)
        }
        if (!target || ancestors.has(value) || key === ID || key === 'choiceId') return
        checks?.reference(kind, id, value)
        ancestors.add(value)
        visit(target, [...path, FIELD.REFERENCE], '')
        ancestors.delete(value)
      } else {
        invalid('Unsupported definition value in ' + id + ' at ' + JSON.stringify(path))
      }
    }
    visit(rules, [kind], '')
  }

  return { version: DEFINITION_VERSION, columns: [...columns.keys()], records }
}

export class PolicyDefinitionMismatch extends Error {}

export function definitionIndex(table: DefinitionTable) {
  if (table.version !== DEFINITION_VERSION && table.version !== OBJECT_VERSION) throw new Error('Unknown definition format')
  const ids = { [KIND.CARD]: new Map<string, number>(), [KIND.HERO]: new Map<string, number>() }
  const cached = new WeakMap<Definition, number>()
  const verified = new WeakSet<ReadonlyMap<string, CardDefinition>>()
  table.records.forEach((record, i) => ids[record.kind].set(record.id, i + 1))
  function lookup(kind: Kind, definition?: Definition, recheck = false) {
    if (!definition) throw new Error('Missing visible ' + kind + ' definition')
    const known = cached.get(definition)
    if (known && !recheck) return known
    const index = ids[kind].get(definition.id)
    if (!index || JSON.stringify(rulesOf(definition)) !== JSON.stringify(table.records[index - 1].rules)) {
      throw new PolicyDefinitionMismatch('Rebuild the definition dataset for ' + kind + ' ' + definition.id)
    }
    cached.set(definition, index)

    return index
  }

  return {
    objects: table.version === OBJECT_VERSION ? table : undefined,
    // Check related cards too. A summon target can change without editing its source.
    checkCards(cards: ReadonlyMap<string, CardDefinition>) {
      if (verified.has(cards)) return
      for (const card of cards.values()) lookup(KIND.CARD, card, true)
      verified.add(cards)
    },
    card: (card?: CardDefinition) => lookup(KIND.CARD, card),
    hero: (hero?: HeroDefinition) => lookup(KIND.HERO, hero),
  }
}

export interface DefinitionIndex {
  objects?: DefinitionTable
  checkCards(cards: ReadonlyMap<string, CardDefinition>, deck: readonly { cardId: string }[]): void
  card(card?: CardDefinition): number
  hero(hero?: HeroDefinition): number
}
