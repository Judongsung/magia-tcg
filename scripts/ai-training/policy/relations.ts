import { MECHANICS, STATUS } from '../../../src/constants/battle/mechanics.ts'
import { BATTLE_RULES } from '../../../src/constants/battle/rules.ts'
import { CARD_ZONE, CONDITION, EFFECT, EFFECT_TARGET as TARGET, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { auraTargets } from '../../../src/game/battle/board/calculateBoardAuras.ts'
import { designatedSlot, inFormation, offsetBoardSlot, unitAtSlot } from '../../../src/game/battle/board/positions.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { searchGroups } from '../../../src/game/battle/effects/cards/searchCard.ts'
import { targetCandidates } from '../../../src/game/battle/effects/targets.ts'
import { conditionsMet, matchesUnit } from '../../../src/game/battle/resolution/conditions.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleState, BattleUnit, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { CardCondition } from '../../../src/game/cards/definition.ts'
import { isChosenUnitTarget } from '../../../src/game/cards/effectSpecs.ts'

const CHANNEL = {
  TECHNOLOGY: 'technology', FORMATION: 'inFormation', READY: 'conditionMet', BLOCKED: 'conditionUnmet',
  TARGETS: 'filterMatches', TARGETED: 'matchedByFilter', AURA: 'auraTargets', BENEFIT: 'receivesAura',
  SUPPORT: 'handAuraMatches', SUPPORTED: 'matchesHandAura', GRAVE: 'graveMatches', EXILE: 'exileMatches',
  FOUND: 'matchesSearch', EVENTS: 'attackEventMatches', TRIGGERS: 'matchesAttackEvent',
} as const
export const RELATION_OPTION = '--relations'
export const RELATION_FIELDS = Object.values(CHANNEL)
export const EDGES_OPTION = '--relation-bias'
const EDGE = {
  FILTER: 'filter', CHOSEN: 'chosen', SACRIFICE: 'sacrifice', AURA: 'aura', SUPPORT: 'handAura',
  GRAVE: 'grave', EXILE: 'exile', EVENT: 'attackEvent', DESIGNATED: 'designated',
  LEFT: 'left', RIGHT: 'right', FACING: 'facing',
} as const
type EdgeKind = typeof EDGE[keyof typeof EDGE]
export const ATTACK_EDGE = { HERO: 'attackHero', UNIT: 'attackUnit' } as const
export const DEFINITION_EDGE = {
  EQUIPMENT: 'equipment', PROJECT: 'project', PENDING: 'pending', REVEALED_HAND: 'revealedHand',
} as const
export const STATE_EDGE = { LINK: 'link', PROTECTOR: 'protector' } as const
function directed(kinds: Record<string, string>) {
  return Object.values(kinds).flatMap(kind => [kind, kind + '.reverse'])
}
export const EDGE_TYPES = directed(EDGE)
export const ATTACK_EDGE_TYPES = [...EDGE_TYPES, ...directed(ATTACK_EDGE)]
export const DEFINITION_EDGE_TYPES = [...ATTACK_EDGE_TYPES, ...directed(DEFINITION_EDGE)]
export const STATE_EDGE_TYPES = [...DEFINITION_EDGE_TYPES, ...directed(STATE_EDGE)]
export type RelationEdge = [source: number, target: number, type: number]
export interface RelationGraph { edges: RelationEdge[]; slots: Map<PlayerIndex, number[]> }
export function connectPair(edges: RelationEdge[], source: number, target: number,
  kind: EdgeKind | typeof ATTACK_EDGE[keyof typeof ATTACK_EDGE] | typeof DEFINITION_EDGE[keyof typeof DEFINITION_EDGE]
    | typeof STATE_EDGE[keyof typeof STATE_EDGE]) {
  const index = STATE_EDGE_TYPES.indexOf(kind)
  edges.push([source, target, index], [target, source, index + 1])
}

type Channel = typeof RELATION_FIELDS[number]
const INDEX = new Map(RELATION_FIELDS.map((name, i) => [name, i]))
const COUNT_SCALE = BATTLE_RULES.BOARD_SLOTS
const SUPPORTED_TARGETS = new Set<string>([
  TARGET.FRIENDLY_UNITS, TARGET.OTHER_FRIENDLY_UNITS, TARGET.CHOSEN_FRIENDLY_UNIT, TARGET.CHOSEN_ENEMY_UNIT,
  TARGET.CHOSEN_HAND_CARD, TARGET.GRAVEYARD_CARD, TARGET.GRAVEYARD_UNIT, TARGET.RANDOM_GRAVEYARD_CARD, TARGET.EXILED_CARD,
])

// One pass over the masked decision, before considering any moves. Counts describe
// compatible pairs, not guaranteed outcomes of playing a card or resolving a chain.
export function appendRelations(view: BattleState, owner: PlayerIndex, tokens: number[][],
  byId: Map<number, number>, heroes: number[], graph?: RelationGraph, offers?: Map<string, number>) {
  const offset = tokens[0].length
  const cards = battleCards(view)
  const player = view.players[owner]
  for (const token of tokens) {
    for (let i = 0; i < RELATION_FIELDS.length; i++) token.push(0)
  }

  function add(index: number, channel: Channel, amount = 1) {
    tokens[index][offset + INDEX.get(channel)!] += amount
  }
  function connect(source: number, target: number, kind: EdgeKind) {
    if (graph) connectPair(graph.edges, source, target, kind)
  }
  function link(source: number, id: number, kind: EdgeKind, outgoing: Channel, incoming: Channel) {
    const target = byId.get(id)
    if (target === undefined) return
    add(source, outgoing, 1 / COUNT_SCALE)
    add(target, incoming, 1 / COUNT_SCALE)
    connect(source, target, kind)
  }
  function condition(source: number, conditions?: CardCondition[]) {
    if (!conditions?.length) return
    add(source, conditionsMet(view, owner, conditions) ? CHANNEL.READY : CHANNEL.BLOCKED)
  }

  const friendly = player.board.filter(unit => unit !== null)
  if (graph) {
    // Read relative positions from the placing player's side, including empty placement slots.
    const enemies = view.players[opponent(owner)].board
    for (const [slot, index] of graph.slots.get(owner)!.entries()) {
      const left = unitAtSlot(player.board, offsetBoardSlot(owner, slot, -1))
      const right = unitAtSlot(player.board, offsetBoardSlot(owner, slot, 1))
      const facing = unitAtSlot(enemies, slot)
      if (left && left !== player.board[slot]) connect(index, byId.get(left.instanceId)!, EDGE.LEFT)
      if (right && right !== player.board[slot]) connect(index, byId.get(right.instanceId)!, EDGE.RIGHT)
      if (facing) connect(index, byId.get(facing.instanceId)!, EDGE.FACING)
    }
  }
  for (const [i, side] of [owner, opponent(owner)].entries()) {
    const current = view.players[side]
    const board = side === owner ? friendly
      : current.board.filter((unit): unit is BattleUnit => unit !== null && unit.concealedCost === undefined)
    add(heroes[i], CHANNEL.TECHNOLOGY, (current.statuses[STATUS.TECHNOLOGY]?.stacks ?? 0) / MECHANICS.TECHNOLOGY_LIMIT)
    for (const unit of board) {
      const source = byId.get(unit.instanceId)!
      if (inFormation(view, side, unit)) add(source, CHANNEL.FORMATION)
      const card = cards.get(unit.cardId)!
      if (!unit.suppressIntrinsicAuras) {
        for (const aura of card.auras ?? []) {
          // Enemy hand predicates cannot be evaluated from a masked hand.
          if (side !== owner && aura.conditions?.some(c => c.type === CONDITION.HAND_CARD)) continue
          for (const target of auraTargets(view, side, aura, board, unit)) {
            link(source, target.instanceId, EDGE.AURA, CHANNEL.AURA, CHANNEL.BENEFIT)
          }
        }
      }
      for (const effect of card.effects) {
        if (effect.trigger !== TRIGGER.FRIENDLY_UNIT_ATTACK || !effect.eventFilter) continue
        for (const attacker of board) {
          if (matchesUnit(view, attacker, effect.eventFilter)) link(source, attacker.instanceId, EDGE.EVENT, CHANNEL.EVENTS, CHANNEL.TRIGGERS)
        }
      }
    }
  }

  function playable(source: number, entry: { instanceId: number; cardId: string }) {
    const card = cards.get(entry.cardId)!
    if (graph) {
      const slot = designatedSlot(view, owner, entry.cardId)
      if (slot !== undefined) connect(source, graph.slots.get(owner)![slot], EDGE.DESIGNATED)
    }
    for (const aura of card.auras ?? []) {
      condition(source, aura.conditions)
      if (aura.target !== TARGET.FRIENDLY_UNITS && aura.target !== TARGET.OTHER_FRIENDLY_UNITS) continue
      for (const unit of friendly) {
        if (matchesUnit(view, unit, aura.filter)) link(source, unit.instanceId, EDGE.SUPPORT, CHANNEL.SUPPORT, CHANNEL.SUPPORTED)
      }
    }
    for (const effect of card.effects) {
      if (effect.trigger !== TRIGGER.PLAY && effect.trigger !== TRIGGER.ENTER) continue
      condition(source, effect.conditions)
      const filtered = effect.filter && effect.target && SUPPORTED_TARGETS.has(effect.target)
      const sacrifice = effect.type === EFFECT.SACRIFICE_UNIT
      if (effect.target && (filtered || (graph && (sacrifice || isChosenUnitTarget(effect.target))))) {
        for (const id of targetCandidates(view, owner, entry.instanceId, effect.target, effect)) {
          if (typeof id !== 'number') continue
          if (filtered) link(source, id, sacrifice ? EDGE.SACRIFICE : EDGE.FILTER, CHANNEL.TARGETS, CHANNEL.TARGETED)
          else if (byId.has(id)) connect(source, byId.get(id)!, sacrifice ? EDGE.SACRIFICE : EDGE.CHOSEN)
        }
      }
      if (offers || effect.type !== EFFECT.SEARCH_CARD) continue
      // Test each public zone independently. Never infer availability from deck order.
      for (const zone of effect.fromZones ?? []) {
        if (zone !== CARD_ZONE.GRAVEYARD && zone !== CARD_ZONE.EXILE) continue
        const channel = zone === CARD_ZONE.GRAVEYARD ? CHANNEL.GRAVE : CHANNEL.EXILE
        for (const group of searchGroups(view, player, { ...effect, fromZones: [zone] })) {
          const kind = zone === CARD_ZONE.GRAVEYARD ? EDGE.GRAVE : EDGE.EXILE
          for (const found of group) link(source, found.instanceId, kind, channel, CHANNEL.FOUND)
        }
      }
    }
  }
  for (const entry of player.hand) playable(byId.get(entry.instanceId)!, entry)
  // Offered definitions have no instance in any pile yet.
  for (const [cardId, token] of offers ?? []) playable(token, { cardId, instanceId: 0 })
}
