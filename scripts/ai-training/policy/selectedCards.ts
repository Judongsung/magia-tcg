import { GRANTABLE_TAGS } from '../../../src/constants/battle/rules.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import type { BattleCard, BattleUnit } from '../../../src/game/battle/types.ts'
import type { CardDefinition, CardEffect } from '../../../src/game/cards/definition.ts'

export const ROLE = {
  HAND: 'hand', GRAVE: 'grave', EXILE: 'exile', OFFER: 'offer', ALLY: 'ally', ENEMY: 'enemy',
} as const
export const CARD_ROLES = Object.values(ROLE)
type Role = typeof CARD_ROLES[number]
type Attributes = Record<string, number>
export interface CardSelections {
  cards: Attributes[]
  groups: [candidate: number, role: Role, indices: number[]][]
}

const cache = new WeakMap<CardDefinition, Attributes>()

export function invalidateCardAttributes(card: CardDefinition) {
  cache.delete(card)
}

// Only mechanical attributes enter the model. IDs are used solely for resolving
// definitions and sharing the same instance between alternatives.
function staticAttributes(card: CardDefinition) {
  const known = cache.get(card)
  if (known) return known
  const a: Attributes = {
    ['type.' + card.type]: 1, cost: card.cost, attack: card.attack ?? 0, health: card.health ?? 0,
    equipAttack: card.equip?.attack ?? 0, equipHealth: card.equip?.health ?? 0,
  }

  function add(key: string, value = 1) {
    a[key] = (a[key] ?? 0) + value
  }
  function visit(effects: CardEffect[], parent?: string) {
    for (const effect of effects) {
      const trigger = effect.trigger ?? parent
      add('effect.' + effect.type)
      if (trigger) {
        add('trigger.' + trigger)
        add('when.' + trigger + '.' + effect.type)
      }
      if (effect.target) add('target.' + effect.target)
      for (const key of ['amount', 'attack', 'health'] as const) {
        if (effect.resultRefs?.[key]) add('dynamic.' + key)
        else if (effect[key]) add(key + '.' + effect.type, effect[key])
      }
      if (effect.conditions?.length) add('conditional')
      if (effect.copySourceStats) add('copyStats')
      if (effect.discardAtTurnEnd) add('temporary')
      if (effect.effects) visit(effect.effects, trigger)
      for (const option of effect.options ?? []) visit(option.effects, trigger)
      for (const branch of effect.branches ?? []) visit(branch.effects, trigger)
    }
  }

  visit(card.effects)
  for (const aura of card.auras ?? []) add('aura.' + aura.type)
  for (const tag of card.equip?.grantTags ?? []) if (GRANTABLE_TAGS.includes(tag)) add('equip.' + tag)
  cache.set(card, a)

  return a
}

export function cardSelections() {
  const cards: Attributes[] = []
  const definitions: (CardDefinition | undefined)[] = []
  const groups: CardSelections['groups'] = []
  const indices = new Map<BattleCard | CardDefinition, number>()
  const roles = new Map<Role, number[]>()
  let last = -1

  function register(card?: CardDefinition, entry?: BattleCard | BattleUnit, price?: number) {
    const key = entry ?? card
    if (!key) return
    let index = indices.get(key)
    if (index === undefined) {
      const unit = entry && 'summonedTurn' in entry ? entry : undefined
      const bonus = cardStatBonus(entry)
      const attrs: Attributes = {
        ...(card ? staticAttributes(card) : {}),
        currentCost: price ?? unit?.concealedCost ?? card?.cost ?? 0,
        currentAttack: unit?.attack ?? ((card?.attack ?? 0) + (bonus?.attack ?? 0)),
        currentHealth: unit?.health ?? ((card?.health ?? 0) + (bonus?.health ?? 0)),
        expires: Number(!!entry?.discardAtTurnEnd),
      }
      for (const tag of unit?.tags ?? card?.tags ?? []) {
        if (GRANTABLE_TAGS.includes(tag)) attrs['tag.' + tag] = 1
      }
      index = cards.length
      indices.set(key, index)
      cards.push(attrs)
      definitions.push(card)
    }

    return index
  }

  function add(i: number, role: Role, card?: CardDefinition, entry?: BattleCard | BattleUnit, price?: number) {
    const index = register(card, entry, price)
    if (index === undefined) return
    if (i !== last) {
      roles.clear()
      last = i
    }
    let refs = roles.get(role)
    if (!refs) {
      refs = []
      roles.set(role, refs)
      groups.push([i, role, refs])
    }
    refs.push(index)
  }

  return { cards, groups, definitions, add, register }
}

export type SelectionWriter = ReturnType<typeof cardSelections>
