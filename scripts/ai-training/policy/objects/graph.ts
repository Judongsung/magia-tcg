import { effectOwner, heroPowerInstanceId, opponent } from '../../../../src/game/battle/players.ts'
import { battleCards } from '../../../../src/game/battle/cards/cardCatalog.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import type { CardEffect } from '../../../../src/game/cards/definition.ts'
import type { HeroPowerDefinition } from '../../../../src/game/heroes/definition.ts'
import { DEFINITION_KIND } from '../definitions.ts'
import type { Candidate } from '../actions.ts'
import type { DefinitionIndex } from '../definitions.ts'
import type { Entities } from '../entities.ts'
import type { ObjectWriter } from '../observation.ts'
import { connectPair, DEFINITION_EDGE } from '../relations.ts'
import { objectEdge, OBJECT_EDGE as EDGE } from '../spatial.ts'
import { bindChoices } from './choices.ts'
import { connectEffects, effectEdge } from './effects.ts'

const NONE = 0
type Origin = { token: number; side: PlayerIndex; instance?: number }

function optionIndex(effects: CardEffect[], path: string, value: string | number): number | undefined {
  for (const effect of effects) {
    if (effect.choiceId === path && effect.options) {
      const index = effect.options.findIndex(option => option.id === value)
      if (index >= 0) return index + 1
    }
    const nested = optionIndex(effect.effects ?? [], path, value)
    if (nested) return nested
    for (const branch of [...effect.options ?? [], ...effect.branches ?? []]) {
      const found = optionIndex(branch.effects, path, value)
      if (found) return found
    }
  }
}

export function appendObjects(view: BattleState, owner: PlayerIndex, candidates: Candidate[], entities: Entities,
  byId: Map<number, number>, offers: Map<string, number>, heroes: number[], catalog: DefinitionIndex, write: ObjectWriter) {
  const table = catalog.objects!
  const cards = battleCards(view)
  const { tokens } = entities
  const definitions = entities.definitions!
  const edges = entities.edges!
  const own = view.players[owner]
  const origins: Origin[] = []
  const sides = [owner, opponent(owner)]
  const index = (id: string) => catalog.card(cards.get(id))
  const rule = (token: number) => table.records[definitions[token] - 1]
  function create(definition = NONE) {
    definitions.push(definition)
    return tokens.push(Array(tokens[0].length).fill(0)) - 1
  }
  function visible(side: PlayerIndex, entry: BattleCard) {
    const token = byId.get(entry.instanceId)
    if (token === undefined || !definitions[token]) return
    origins.push({ token, side, instance: entry.instanceId })
  }
  for (const [i, side] of sides.entries()) {
    const player = view.players[side]
    const instance = heroPowerInstanceId(side)
    byId.set(instance, heroes[i])
    origins.push({ token: heroes[i], side, instance })
    if (player.project) visible(side, player.project)
    for (const entry of player.board) {
      if (!entry || (side !== owner && entry.concealedCost !== undefined)) continue
      visible(side, entry)
      for (const gear of entry.equipment ?? []) visible(side, gear)
    }
    for (const entry of [...player.graveyard, ...player.exile]) visible(side, entry)
    if (side === owner || own.opponentHandRevealed) for (const entry of player.hand) visible(side, entry)
  }
  for (const token of offers.values()) origins.push({ token, side: owner })

  function pending(cardId: string, instance?: number) {
    const existing = instance !== undefined ? byId.get(instance) : undefined
    if (existing !== undefined) return existing
    const token = create(index(cardId))
    connectPair(edges, heroes[0], token, DEFINITION_EDGE.PENDING)
    origins.push({ token, side: owner, instance })
    return token
  }
  const step = view.pendingChoice?.step
  function choiceSource() {
    if (!step || view.pendingChoice?.owner !== owner || !('source' in step)) return
    const actor = ('context' in step && step.context?.sourceOwner !== undefined) ? step.context.sourceOwner : step.owner
    if (actor !== owner) {
      const token = byId.get(step.source.instanceId)
      return step.source.concealedCost === undefined && token !== undefined && definitions[token] ? token : undefined
    }

    return pending(step.source.cardId, step.source.instanceId)
  }
  const source = choiceSource()
  const placement = view.pendingSummon
  const summon = placement?.controller === owner ? pending(placement.cardId, placement.entry?.instanceId) : undefined
  bindChoices(entities, candidates, byId, offers, heroes, source, summon, (from, path, value, fallback, group) => {
    const token = create()
    const rules = rule(from)?.rules
    const power = rules?.power as HeroPowerDefinition | undefined
    const effects = rules?.effects as CardEffect[] | undefined
    const order = optionIndex(effects ?? power?.effects ?? [], path, value)
      ?? optionIndex(power?.passive?.effects ?? [], path, value) ?? fallback
    write(token, 'option', { order, group })
    return token
  })

  const copies = new Map<string, BattleCard[]>()
  for (const card of own.deck) {
    const group = copies.get(card.cardId) ?? []
    group.push(card)
    copies.set(card.cardId, group)
  }

  const species = [new Map<string, number>(), new Map<string, number>()]
  function kind(side: PlayerIndex, id: string) {
    const known = species[side].get(id)
    if (known !== undefined) return known
    const token = create(index(id))
    species[side].set(id, token)
    const self = side === owner
    const count = copies.get(id)?.length ?? 0
    write(token, 'species', {
      self, deckKnown: self, deckCount: self ? count : undefined, empty: self ? !count : undefined,
      summoned: self ? own.summonedByCard[id] ?? 0 : undefined,
      member: self ? !!own.project?.members?.includes(id) : undefined,
    })
    return token
  }

  function references(token: number, side: PlayerIndex) {
    const record = rule(token)
    for (const ref of record.references ?? []) {
      const target = kind(effectOwner(side, ref.side), ref.id)
      objectEdge(edges, token, target, ref.exclude ? EDGE.EXCLUDE : effectEdge(ref.effect))
    }
  }
  for (const { token, side } of origins) {
    const record = rule(token)
    if (record.kind === DEFINITION_KIND.CARD) objectEdge(edges, token, kind(side, record.id), EDGE.COPY)
    references(token, side)
  }
  const parent = placement?.source
  if (summon !== undefined && parent && (parent.owner === owner || parent.concealedCost === undefined)) {
    const target = cards.has(parent.id) ? kind(parent.owner, parent.id) : heroes[sides.indexOf(parent.owner)]
    objectEdge(edges, summon, target, EDGE.REF)
  }
  for (const id of [...Object.keys(own.summonedByCard), ...own.project?.members ?? []]) kind(owner, id)
  for (const allowed of view.allowedVictorySources ?? []) {
    if (cards.has(allowed.cardId)) write(kind(allowed.owner, allowed.cardId), 'victory', { allowed: true })
  }

  // A deck is a multiset. Only identical copies share a node. Grouping never reads draw order.
  const deckTokens = new Map<number, number>()
  for (const [id, entries] of [...copies].sort(([a], [b]) => index(a) - index(b))) {
    const parent = kind(owner, id)
    const groups = new Map<string, BattleCard[]>()
    for (const entry of entries) {
      const { instanceId, cardId: _id, ...extra } = entry
      if (!Object.keys(extra).length) {
        deckTokens.set(instanceId, parent)
        continue
      }
      const key = JSON.stringify(extra)
      const group = groups.get(key) ?? []
      group.push(entry)
      groups.set(key, group)
    }
    for (const key of [...groups.keys()].sort()) {
      const group = groups.get(key)!
      const token = create(index(id))
      objectEdge(edges, parent, token, EDGE.MODIFIED)
      write(token, 'modified', { count: group.length, copy: group[0] })
      for (const copy of group) deckTokens.set(copy.instanceId, token)
    }
  }

  for (const [i, side] of sides.entries()) {
    const player = view.players[side]
    for (const [phase, steps] of [player.turnReactions, player.nextTurnStartEffects].entries()) {
      for (const [order, reaction] of (steps ?? []).entries()) {
        const actor = reaction.context?.sourceOwner ?? reaction.owner
        const from = byId.get(reaction.source.instanceId)
        if (actor !== owner && (from === undefined || !definitions[from] || reaction.source.concealedCost !== undefined)) continue
        const token = create(from === undefined ? index(reaction.source.cardId) : definitions[from])
        objectEdge(edges, heroes[i], token, EDGE.EFFECT)
        if (from !== undefined) objectEdge(edges, token, from, EDGE.REF)
        references(token, actor)
        write(token, 'reaction', { phase, order, trigger: reaction.trigger, effects: reaction.effects })
      }
    }
  }
  for (const [order, modifier] of [...view.costModifiers ?? [], ...view.valueModifiers ?? []].entries()) {
    const token = create()
    objectEdge(edges, heroes[sides.indexOf(modifier.owner)], token, EDGE.EFFECT)
    const rule = modifier.modifier
    if ('filter' in rule && rule.filter) {
      const recipient = effectOwner(modifier.owner, rule.side)
      const { cardId, excludeCardId } = rule.filter
      if (cardId) objectEdge(edges, token, kind(recipient, cardId), EDGE.REF)
      if (excludeCardId) objectEdge(edges, token, kind(recipient, excludeCardId), EDGE.EXCLUDE)
    }
    if ('source' in modifier && modifier.source && (modifier.source.owner === owner || !modifier.source.concealed)) {
      const from = byId.get(modifier.source.instanceId)
      if (from !== undefined && definitions[from]) objectEdge(edges, token, from, EDGE.REF)
    }
    write(token, 'modifier', { order, modifier })
  }

  for (const origin of origins) {
    if (origin.side !== owner) continue
    connectEffects(view, owner, origin, rule(origin.token), edges, byId, deckTokens, write)
  }
}
