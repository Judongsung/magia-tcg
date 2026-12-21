import { invalidateCardFeatures } from '../../../src/game/ai/learning/cardFeatures.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import type { CardDefinition } from '../../../src/game/cards/definition.ts'
import type { HeroDefinition } from '../../../src/game/heroes/definition.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import type { Model } from '../model.ts'
import { DEFINITION_KIND, DEFINITION_VERSION, definitionTable, PolicyDefinitionMismatch, rulesOf, type DefinitionIndex } from './definitions.ts'
import { invalidateCardAttributes } from './selectedCards.ts'
import { policyScorer, policyStrategy } from './strategy.ts'

const { CARD, HERO } = DEFINITION_KIND
type Kind = typeof CARD | typeof HERO
type Scorer = ReturnType<typeof policyScorer>

class CatalogChanged extends Error {}

// JSON.stringify normally omits undefined and serializes non-finite numbers as null.
function signature(rules: Record<string, unknown>) {
  return JSON.stringify(rules, (_, value) =>
    value === undefined || (typeof value === 'number' && !Number.isFinite(value)) ? { invalid: String(value) } : value)
}

// Keep the checkpoint's column order and weights. Only the sparse rows belong to the live catalog.
export function bindLiveDefinitions(model: Model, cards: ReadonlyMap<string, CardDefinition>, heroes: HeroDefinition[]) {
  const context = model.context
  const spec = context?.entities
  const frozen = spec?.definitions
  if (!context || !spec || !frozen) throw new Error('Live policy requires definition weights')
  if (frozen.version !== DEFINITION_VERSION) throw new Error('Live catalog binding only supports E10 definitions')

  const columns = new Map(frozen.columns.map((name, i) => [name, i]))
  const previous = new Map(frozen.records.map(row => [row.kind + '/' + row.id, row]))
  const issues = new Map<string, string>()
  const references = new Map<string, Set<string>>()
  const live = definitionTable(cards.values(), heroes, {
    reference(kind, id, target) {
      const key = kind + '/' + id
      if (!references.has(key)) references.set(key, new Set())
      references.get(key)!.add(target)
    },
    invalid(kind, id, reason) {
      issues.set(kind + '/' + id, reason)
    },
  })
  const signatures = new Map(live.records.map(row => [row.kind + '/' + row.id, signature(row.rules)]))
  const indices = new Map<string, number>()
  const records: typeof live.records = []

  for (const row of live.records) {
    const key = row.kind + '/' + row.id
    if (issues.has(key)) continue
    const before = new Map(previous.get(key)?.features)
    const features: typeof row.features = []

    for (const [i, value] of row.features) {
      const name = live.columns[i]
      const column = columns.get(name)
      if (column === undefined) {
        issues.set(key, 'unknown rule column ' + name)
        break
      }
      // Preserve the original policy even for dormant columns. A changed value needs a usable weight.
      if (before.get(column) !== value && (value !== 0 || before.has(column))) {
        const start = column * spec.width
        if (frozen.weights.slice(start, start + spec.width).every(weight => weight === 0)) {
          issues.set(key, 'untrained rule column ' + name)
          break
        }
      }
      features.push([column, value])
    }
    if (issues.has(key)) continue
    records.push({ ...row, features })
    indices.set(key, records.length)
  }

  // The table visitor reports transitive references too. Check each dependency once per decision.
  const checked = new Set<string>()
  function verify(key: string, definition?: CardDefinition | HeroDefinition) {
    if (checked.has(key)) return
    if (signatures.get(key) !== (definition && signature(rulesOf(definition)))) throw new CatalogChanged(key)
    checked.add(key)
  }

  // Only lookups from the planning view can trigger fallback. Never inspect the opponent's hidden zones.
  function lookup(kind: Kind, definition?: CardDefinition | HeroDefinition) {
    const key = kind + '/' + definition?.id

    verify(key, definition)
    for (const ref of references.get(key) ?? []) verify(CARD + '/' + ref, cards.get(ref))
    const index = indices.get(key)
    if (!index) throw new PolicyDefinitionMismatch(key + ': ' + (issues.get(key) ?? 'missing definition'))

    return index
  }

  const index: DefinitionIndex = {
    checkCards(_, deck) {
      checked.clear()
      for (const entry of deck) lookup(CARD, cards.get(entry.cardId))
    },
    card: card => lookup(CARD, card),
    hero: hero => lookup(HERO, hero),
  }
  const entities = { ...spec, definitions: { ...frozen, records } }
  const bound = { ...model, context: { ...context, entities } }

  return { model: bound, index }
}

function battleHeroes(state: BattleState) {
  return [...new Set(state.players.map(player => player.heroId))].map(id => {
    const hero = findHero(id)
    if (!hero) throw new Error('Missing battle hero ' + id)

    return hero
  })
}

// A development session may replace an existing card or hero without changing its ID.
export function livePolicyScorer(model: Model): Scorer {
  if (!model.context?.entities?.definitions) return policyScorer(model)

  let catalog: ReturnType<typeof battleCards> | undefined
  let score: Scorer | undefined

  return (state, owner, candidates) => {
    const cards = battleCards(state)
    if (score && cards === catalog) {
      try {
        return score(state, owner, candidates)
      } catch (error) {
        if (!(error instanceof CatalogChanged)) throw error
      }
    }

    const bound = bindLiveDefinitions(model, cards, battleHeroes(state))
    for (const card of cards.values()) {
      invalidateCardFeatures(card)
      invalidateCardAttributes(card)
    }
    score = policyScorer(bound.model, undefined, bound.index)
    catalog = cards

    return score(state, owner, candidates)
  }
}

export function livePolicyStrategy(model: Model) {
  return policyStrategy(model, livePolicyScorer(model))
}
