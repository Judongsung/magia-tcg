import { effectOwner, heroPowerInstanceId, opponent } from '../../../../src/game/battle/players.ts'
import { battleCards } from '../../../../src/game/battle/cards/cardCatalog.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import { DEFINITION_KIND, type DefinitionIndex, type TemplateReference } from '../definitions.ts'
import type { Candidate } from '../actions.ts'
import type { Entities } from '../entities.ts'
import type { ObjectWriter } from '../observation.ts'
import { connectPair, DEFINITION_EDGE } from '../relations.ts'
import { objectEdge, OBJECT_EDGE as EDGE } from '../spatial.ts'
import { bindChoices } from './choices.ts'
import { connectEffects, effectEdge } from './effects.ts'
import { connectModifiers } from './modifiers.ts'

const NONE = 0
type Origin = { token: number; side: PlayerIndex; instance?: number; inactive?: boolean }

export function appendObjects(view: BattleState, owner: PlayerIndex, candidates: Candidate[], entities: Entities,
  byId: Map<number, number>, offers: Map<string, number>, heroes: number[], catalog: DefinitionIndex, write: ObjectWriter,
  structured = false) {
  const table = catalog.objects!
  const cards = battleCards(view)
  const { tokens } = entities
  const definitions = entities.definitions!
  const edges = entities.edges!
  const own = view.players[owner]
  const origins = new Map<number, Origin>()
  const sides = [owner, opponent(owner)]
  const index = (id: string) => catalog.card(cards.get(id))
  const rule = (token: number) => table.records[definitions[token] - 1]
  function create(definition = NONE) {
    definitions.push(definition)
    return tokens.push(Array(tokens[0].length).fill(0)) - 1
  }
  function visible(side: PlayerIndex, entry: BattleCard, active = true) {
    const token = byId.get(entry.instanceId)
    if (token === undefined || !definitions[token]) return
    origins.set(token, { token, side, instance: entry.instanceId, inactive: !active })
  }
  const copies = new Map<string, BattleCard[]>()
  for (const card of own.deck) {
    const group = copies.get(card.cardId) ?? []
    group.push(card)
    copies.set(card.cardId, group)
  }
  const species = [new Map<string, number>(), new Map<string, number>()]
  for (const [i, side] of sides.entries()) {
    const player = view.players[side]
    const instance = heroPowerInstanceId(side)
    byId.set(instance, heroes[i])
    origins.set(heroes[i], { token: heroes[i], side, instance })
    if (player.project) visible(side, player.project)
    for (const entry of player.board) {
      if (!entry || (side !== owner && entry.concealedCost !== undefined)) continue
      visible(side, entry)
      for (const gear of entry.equipment ?? []) visible(side, gear)
    }
    for (const entry of [...player.graveyard, ...player.exile]) visible(side, entry, false)
    if (side === owner || own.opponentHandRevealed) for (const entry of player.hand) visible(side, entry)
  }
  for (const token of offers.values()) origins.set(token, { token, side: owner })

  function pending(cardId: string, instance?: number) {
    const existing = instance !== undefined ? byId.get(instance) : undefined
    // The resolving spell can already be in the graveyard. Promote its existing
    // node before adding any edges so it has exactly one copyOf relationship.
    const token = existing ?? create(index(cardId))
    if (existing === undefined) connectPair(edges, heroes[0], token, DEFINITION_EDGE.PENDING)
    origins.set(token, { token, side: owner, instance })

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
    const at = table.options?.findIndex(o => o.source === definitions[from] && o.choice === path && o.id === value) ?? -1
    const choice = table.options?.[at]
    const token = create(choice ? table.records.length + at + 1 : NONE)
    if (choice) references(token, origins.get(from)?.side ?? owner, choice.references)
    write(token, 'option', { order: choice?.order ?? fallback, group })

    return token
  })

  function kind(side: PlayerIndex, id: string) {
    const known = species[side].get(id)
    if (known !== undefined) return known
    const token = create(index(id))
    // Register before walking references, so a cycle closes on the same node.
    species[side].set(id, token)
    const self = side === owner
    const count = copies.get(id)?.length ?? 0
    write(token, 'species', {
      self, deckKnown: self, deckCount: self ? count : undefined, empty: self ? !count : undefined,
      summoned: self ? own.summonedByCard[id] ?? 0 : undefined,
      member: self ? !!own.project?.members?.includes(id) : undefined,
    })
    if (self) writeUses(token)
    references(token, side)

    return token
  }

  function writeUses(token: number) {
    rule(token).onceKeys?.forEach((key, i) => write(token, 'once/' + i, { used: own.usedSummonKeys.includes(key) }))
  }

  function references(token: number, side: PlayerIndex, refs: TemplateReference[] = rule(token).references ?? []) {
    for (const ref of refs) {
      const target = kind(effectOwner(side, ref.side), ref.id)
      objectEdge(edges, token, target, ref.exclude ? EDGE.EXCLUDE : effectEdge(ref.effect))
    }
  }
  for (const { token, side, inactive } of origins.values()) {
    const record = rule(token)
    if (record.kind === DEFINITION_KIND.CARD) objectEdge(edges, token, kind(side, record.id), EDGE.COPY)
    if (!inactive) references(token, side)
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
  const modifiers = [...view.costModifiers ?? [], ...view.valueModifiers ?? []]
  const active: number[] = []
  for (const [order, modifier] of modifiers.entries()) {
    const token = create()
    objectEdge(edges, heroes[sides.indexOf(modifier.owner)], token, EDGE.EFFECT)
    const rule = modifier.modifier
    if ('value' in rule) active.push(token)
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

  if (structured) {
    connectModifiers(view, owner, edges, species, heroes, [...origins.values()].filter(o => !o.inactive).map(o => ({
      token: o.token, side: o.side, record: rule(o.token),
    })), active)
  }

  for (const origin of origins.values()) {
    if (origin.side !== owner || origin.inactive) continue
    writeUses(origin.token)
    connectEffects(view, owner, origin, rule(origin.token), edges, byId, deckTokens, write)
  }
}
