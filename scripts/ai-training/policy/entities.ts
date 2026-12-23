import { BATTLE_ACTION, BATTLE_FIELD, COMBAT_TAGS as TAG, HERO_TARGET } from '../../../src/constants/battle/rules.ts'
import { EFFECT, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { MECHANICS } from '../../../src/constants/battle/mechanics.ts'
import { CARD_TAG, CARD_TYPES } from '../../../src/constants/cards/definition.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../../src/game/battle/cards/cardCost.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import type { BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import type { Candidate } from './actions.ts'
import type { EntitySpec } from '../model.ts'
import { encodeView, POLICY_COLUMNS, POLICY_VERSION } from './features.ts'
import { cardSelections, ROLE } from './selectedCards.ts'
import { appendRelations, ATTACK_EDGE, connectPair, DEFINITION_EDGE, RELATION_FIELDS, STATE_EDGE, type RelationEdge } from './relations.ts'
import { definitionIndex, NO_DEFINITION, OBJECT_VERSION, type DefinitionIndex } from './definitions.ts'
import { observe, stateDictionary, stateRows, type Snapshot, type StateDictionary, type StateRows } from './observation.ts'
import { BOARD_REFERENCE, EFFECT_EDGE, isSpatial, referenceEdge } from './spatial.ts'
import { unitAtSlot } from '../../../src/game/battle/board/positions.ts'
import { appendObjects } from './objects/graph.ts'

const FLAGS = [
  ...[TAG.TAUNT, TAG.SHIELD, TAG.STEALTH, TAG.RUSH, TAG.CHARGE, TAG.LIFESTEAL, TAG.IMMUNE, CARD_TAG.UNIDENTIFIED].map(t => 'tag.' + t),
  ...[TRIGGER.DEATH, TRIGGER.ENTER, TRIGGER.PLAY, TRIGGER.TURN_END, TRIGGER.TURN_START, TRIGGER.DISCARD].map(t => 'trigger.' + t),
  ...[EFFECT.DAMAGE, EFFECT.BUFF, EFFECT.HEAL, EFFECT.DRAW, EFFECT.SUMMON, EFFECT.DISCARD_FROM_HAND,
    EFFECT.CREATE_CARD, EFFECT.SEARCH_CARD, EFFECT.EXILE, EFFECT.MOVE_CARD, EFFECT.CHANGE_MANA].map(t => 'effect.' + t),
  'conditional', 'expires',
]
const ZONES = [ROLE.ALLY, ROLE.ENEMY, ROLE.HAND, ROLE.GRAVE, ROLE.EXILE, ROLE.OFFER]
export const BOARD_COLUMNS = [...ZONES, 'hero', 'empty', 'position', 'attacked', 'healthMissing', 'cost', 'attack', 'health', ...FLAGS]
const PILE_TYPES = Object.values(CARD_TYPES).map(type => 'type.' + type)
const PILE_OWNER = 'enemyPile'
export const ENTITY_COLUMNS = [...BOARD_COLUMNS, PILE_OWNER, 'pileSize', 'scheduledReturn', 'returnIn', ...PILE_TYPES]
export const RELATION_COLUMNS = [...ENTITY_COLUMNS, ...RELATION_FIELDS]
const ATTACK_FIELD = { FRESH: 'summonedThisTurn', HERO: 'canAttackHero', UNIT: 'canAttackUnit' } as const
export const ATTACK_COLUMNS = [...RELATION_COLUMNS, ...Object.values(ATTACK_FIELD)]
const FRESH = ATTACK_COLUMNS.indexOf(ATTACK_FIELD.FRESH)
const CAN_ATTACK_HERO = ATTACK_COLUMNS.indexOf(ATTACK_FIELD.HERO)
const CAN_ATTACK_UNIT = ATTACK_COLUMNS.indexOf(ATTACK_FIELD.UNIT)
const BOARD_ZONE_COUNT = 3
const PILES = [ROLE.GRAVE, ROLE.EXILE] as const
const SIDE_COUNT = 2
const PILE_SIZE_SCALE = 10

const STAT_SCALE = 8
const HERO_SCALE = 30
const ENEMY_HERO = POLICY_COLUMNS.indexOf('targetsEnemyHero')
const OWN_HERO = POLICY_COLUMNS.indexOf('targetsOwnHero')
const NONE = -1
const POSITION = POLICY_COLUMNS.indexOf('position')

interface TokenContext {
  concealed?: boolean
  hero?: number
  slot?: number
  empty?: boolean
  attacked?: boolean
  missing?: number
  pile?: { enemy: boolean; size: number; returnTurn?: number }
}

export function zoneCount(columns: readonly string[]) {
  return BOARD_ZONE_COUNT + (columns.includes(PILE_OWNER) ? SIDE_COUNT * PILES.length : 0)
}

export interface Entities {
  tokens: number[][]
  // Both boards, hand, then own grave/exile and opposing grave/exile.
  zones: number[][]
  refs: number[][]
  edges?: RelationEdge[]
  lanes?: number[]
  definitions?: number[]
  state?: StateRows
  untrainedColumns?: string[]
}

const indices = new WeakMap<EntitySpec, DefinitionIndex>()
const dictionaries = new WeakMap<EntitySpec, StateDictionary>()

export function entityOptions(spec?: EntitySpec, catalog?: DefinitionIndex): [string[], boolean, DefinitionIndex?, StateDictionary?] {
  if (spec?.definitions && !catalog && !indices.has(spec)) indices.set(spec, definitionIndex(spec.definitions))
  if (spec?.observation && !dictionaries.has(spec)) {
    dictionaries.set(spec, stateDictionary(spec.observation.columns, isSpatial(spec.relations?.types),
      spec.definitions?.version === OBJECT_VERSION, spec.relations?.types.includes(EFFECT_EDGE.SOURCE)))
  }

  return [spec?.columns ?? ENTITY_COLUMNS, !!spec?.relations, catalog ?? (spec && indices.get(spec)), spec && dictionaries.get(spec)]
}

export function entityInputs(state: BattleState, owner: PlayerIndex, candidates: Candidate[], columns = ENTITY_COLUMNS,
  withEdges = false, catalog?: DefinitionIndex, dictionary?: StateDictionary) {
  return entitiesFromView(planningPosition(state, owner).view, owner, candidates, columns, withEdges, catalog, dictionary)
}

export function entitiesFromView(view: BattleState, owner: PlayerIndex, candidates: Candidate[], columns = ENTITY_COLUMNS,
  withEdges = false, catalog?: DefinitionIndex, dictionary?: StateDictionary) {
  const cards = battleCards(view)
  catalog?.checkCards(cards, view.players[owner].deck)
  const selections = cardSelections()
  const rows = encodeView(view, owner, candidates, POLICY_VERSION, selections)
  const spatial = dictionary?.spatial
  const objects = catalog?.objects
  if (!!objects !== !!dictionary?.objects || (objects && !spatial)) throw new Error('Object observation schema mismatch')
  const offers = objects ? new Map<string, number>() : undefined
  if (spatial) {
    if (!catalog || !withEdges) throw new Error('Spatial inputs require definition and relation features')
    // Keep the established column layout so the shared weights can start from the E9 seed.
    for (let i = POSITION; i < rows.length; i += POLICY_COLUMNS.length) rows[i] = 0
  }
  const tokens: number[][] = []
  const definitions: number[] = []
  const zones: number[][] = Array.from({ length: BOARD_ZONE_COUNT }, () => [])
  const includePiles = zoneCount(columns) > BOARD_ZONE_COUNT
  const attacks = columns.includes(ATTACK_FIELD.FRESH)
  const relations = attacks || columns.length === RELATION_COLUMNS.length
  if (withEdges && !relations) throw new Error('Relation edges require relation columns')
  if (catalog && !(withEdges && attacks)) throw new Error('Definitions require attack relations')
  const byId = new Map<number, number>()
  const bySelection = new Map<number, number>()
  const other = opponent(owner)

  function token(zone: string, index?: number, context: TokenContext = {}) {
    const { hero = 0, slot = 0, attacked = false, missing = 0, pile } = context
    const attrs = index === undefined ? undefined : selections.cards[index]
    const id = tokens.length
    if (catalog) definitions.push(index === undefined || context.concealed ? NO_DEFINITION : catalog.card(selections.definitions[index]))
    tokens.push([...ZONES.map(z => Number(zone === z)), Number(hero > 0), Number(!!context.empty), slot,
      Number(attacked), missing / STAT_SCALE, (attrs?.currentCost ?? 0) / STAT_SCALE,
      (attrs?.currentAttack ?? 0) / STAT_SCALE, hero || (attrs?.currentHealth ?? 0) / STAT_SCALE,
      ...FLAGS.map(k => Number(!!attrs?.[k]))])
    if (includePiles) {
      const due = pile?.returnTurn
      tokens[id].push(Number(!!pile?.enemy), (pile?.size ?? 0) / PILE_SIZE_SCALE, Number(due !== undefined),
        due === undefined ? 0 : Math.max(0, due - view.turn) / MECHANICS.TEMPORARY_EXILE_TURNS,
        ...PILE_TYPES.map(k => Number(!!pile && !!attrs?.[k])))
    }
    if (index !== undefined) bySelection.set(index, id)
    if (zone === ROLE.OFFER && index !== undefined) offers?.set(selections.definitions[index]!.id, id)

    return id
  }

  const slots = new Map<PlayerIndex, number[]>()
  const heroes = [owner, other].map((side, i) => {
    const player = view.players[side]
    const zone = side === owner ? ROLE.ALLY : ROLE.ENEMY
    const hero = token(zone, undefined, { hero: player.health / HERO_SCALE })
    if (catalog) definitions[hero] = catalog.hero(findHero(player.heroId))
    const board = player.board.map((unit, j) => {
      const index = unit ? selections.register(cards.get(unit.cardId), unit) : undefined
      const position = spatial ? 0 : (side === 0 ? j + 1 : player.board.length - j) / player.board.length
      const empty = spatial ? !unitAtSlot(player.board, j) : !unit
      const concealed = side !== owner && unit?.concealedCost !== undefined
      const id = token(zone, index, { slot: position, empty, concealed, attacked: unit?.attacked, missing: unit ? unit.maxHealth - unit.health : 0 })
      if (unit) byId.set(unit.instanceId, id)

      return id
    })
    slots.set(side, board)
    zones[i].push(hero, ...board)

    return hero
  })
  for (const entry of view.players[owner].hand) {
    const card = cards.get(entry.cardId)!
    const index = selections.register(card, entry, effectiveCardCost(entry, card, view, owner))
    const id = token(ROLE.HAND, index)
    zones[2].push(id)
    byId.set(entry.instanceId, id)
  }

  if (includePiles) {
    for (const side of [owner, other]) {
      const player = view.players[side]
      for (const role of PILES) {
        const pile = role === ROLE.GRAVE ? player.graveyard : player.exile
        zones.push(pile.map(entry => {
          const index = selections.register(cards.get(entry.cardId), entry)
          const returnTurn = role === ROLE.EXILE ? entry.returnTurn : undefined
          const id = token(role, index, { pile: { enemy: side !== owner, size: pile.length, returnTurn } })
          if (relations) byId.set(entry.instanceId, id)

          return id
        }))
      }
    }
  }

  const refs = candidates.map(({ action }, i) => {
    const source = BATTLE_FIELD.INSTANCE_ID in action ? byId.get(action.instanceId)
      : action.type === BATTLE_ACTION.ATTACK ? byId.get(action.attackerId)
        : action.type === BATTLE_ACTION.POWER ? heroes[0] : undefined
    const slot = BATTLE_FIELD.SLOT in action ? slots.get(view.pendingSummon?.boardOwner ?? owner)?.[action.slot] : undefined
    const ids = [source ?? NONE, slot ?? NONE]
    const offset = i * POLICY_COLUMNS.length
    if (rows[offset + ENEMY_HERO] || (action.type === BATTLE_ACTION.ATTACK && action.target === HERO_TARGET)) ids.push(heroes[1])
    if (rows[offset + OWN_HERO]) ids.push(heroes[0])

    return ids
  })
  for (const [i, zone, indices] of selections.groups) {
    for (const index of indices) refs[i].push(bySelection.get(index) ?? token(zone, index))
  }
  const entities: Entities = { tokens, zones, refs }
  if (relations) {
    if (withEdges) entities.edges = []
    appendRelations(view, owner, tokens, byId, heroes, entities.edges && { edges: entities.edges, slots }, offers)
  }
  if (attacks) {
    for (const token of tokens) token.push(0, 0, 0)
    for (const side of [owner, other]) {
      for (const unit of view.players[side].board) {
        if (unit?.summonedTurn === view.turn) tokens[byId.get(unit.instanceId)!][FRESH] = 1
      }
    }
    // The engine already listed every legal attack. Use the selected target, before interception.
    for (const { action } of candidates) {
      if (action.type !== BATTLE_ACTION.ATTACK) continue
      const source = byId.get(action.attackerId)
      const target = action.target === HERO_TARGET ? heroes[1] : byId.get(action.target)
      if (source === undefined || target === undefined) throw new Error('Missing legal attack endpoint')
      const hero = action.target === HERO_TARGET
      tokens[source][hero ? CAN_ATTACK_HERO : CAN_ATTACK_UNIT] = 1
      if (entities.edges) connectPair(entities.edges, source, target, hero ? ATTACK_EDGE.HERO : ATTACK_EDGE.UNIT)
    }
  }

  if (catalog) {
    const lookup = catalog
    entities.definitions = definitions
    // Append attachments after the original slots, piles and offers. E7 result indices stay valid.
    function attach(host: number, cardId: string, kind: typeof DEFINITION_EDGE[keyof typeof DEFINITION_EDGE], instanceId?: number) {
      const id = tokens.length
      tokens.push(Array(columns.length).fill(0))
      definitions.push(lookup.card(cards.get(cardId)))
      connectPair(entities.edges!, host, id, kind)
      if (objects && instanceId !== undefined) byId.set(instanceId, id)
    }
    for (const [i, side] of [owner, other].entries()) {
      const player = view.players[side]
      if (player.project) attach(heroes[i], player.project.cardId, DEFINITION_EDGE.PROJECT, player.project.instanceId)
      if (side === other && view.players[owner].opponentHandRevealed) {
        for (const card of player.hand) attach(heroes[i], card.cardId, DEFINITION_EDGE.REVEALED_HAND, card.instanceId)
      }
      for (const unit of player.board) {
        if (!unit || !definitions[byId.get(unit.instanceId)!]) continue
        for (const gear of unit.equipment ?? []) attach(byId.get(unit.instanceId)!, gear.cardId, DEFINITION_EDGE.EQUIPMENT, gear.instanceId)
      }
    }
    const pending = view.pendingSummon
    if (!objects && pending?.controller === owner) attach(heroes[0], pending.cardId, DEFINITION_EDGE.PENDING)
    const step = view.pendingChoice?.step
    if (!objects && step && view.pendingChoice?.owner === owner && 'source' in step && step.source.instanceId > 0) {
      const source = byId.get(step.source.instanceId)
      if (source === undefined || definitions[source]) attach(heroes[0], step.source.cardId, DEFINITION_EDGE.PENDING)
    }
  }

  if (dictionary) {
    if (!catalog || !entities.edges) throw new Error('State observations require definitions and relations')
    for (const player of view.players) {
      for (const unit of player.board) {
        if (!unit) continue
        const source = byId.get(unit.instanceId)!
        for (const id of unit.links ?? []) {
          const target = byId.get(id)
          if (target !== undefined && source < target) connectPair(entities.edges, source, target, STATE_EDGE.LINK)
        }
        const protector = unit.attackProtectorId !== undefined ? byId.get(unit.attackProtectorId) : undefined
        if (protector !== undefined) connectPair(entities.edges, source, protector, STATE_EDGE.PROTECTOR)
      }
    }
  }
  if (spatial) {
    entities.lanes = [owner, other].flatMap(side => {
      const ids = slots.get(side)!
      const board = view.players[side].board
      for (const [j, id] of ids.entries()) {
        const unit = unitAtSlot(board, j)
        if (unit && !board[j]) referenceEdge(entities.edges!, id, byId.get(unit.instanceId)!, BOARD_REFERENCE.OCCUPANT)
      }

      return owner === 0 ? ids : ids.slice().reverse()
    })
  }
  let snapshot: Snapshot | undefined
  if (dictionary) {
    const inputs = observe(view, owner, zones, dictionary, spatial ? entities.edges : undefined,
      offers && catalog ? (write, before) => {
        snapshot = before
        appendObjects(view, owner, candidates, entities, byId, offers, heroes, catalog, write, dictionary.structured)
      } : undefined, dictionary.structured ? byId : undefined)
    snapshot ??= inputs
    entities.state = stateRows(inputs)
    if (dictionary.trainedWidth !== undefined && dictionary.columns.length > dictionary.trainedWidth) {
      entities.untrainedColumns = dictionary.columns.slice(dictionary.trainedWidth)
    }
  }

  return { rows, entities, snapshot }
}
