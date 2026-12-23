import { boardPosition } from '../../../src/game/battle/board/positions.ts'
import { opponent, heroPowerInstanceId } from '../../../src/game/battle/players.ts'
import { getStatModifiers } from '../../../src/game/battle/board/statBreakdown.ts'
import type { BattleCard, BattleState, PlayerIndex, TriggerStep } from '../../../src/game/battle/types.ts'
import type { Entities } from './entities.ts'
import type { RelationEdge } from './relations.ts'
import { BOARD_REFERENCE, EFFECT_EDGE, effectRelation, referenceEdge } from './spatial.ts'
import { OMITTED_FIELDS, targetBindings } from './objects/keys.ts'

// A zero sparse entry means absent. Offset non-negative numbers so that even an
// explicit zero survives, including in the difference between two observations.
export type StateRows = [token: number, fields: number[]][]
export interface StateDictionary {
  spatial?: boolean
  objects?: boolean
  structured?: boolean
  columns: string[]
  trainedWidth?: number
  index: (path: string) => number
}
export const STATE_VERSION = 1
const HAND = 2
const PILES = 3
const PROTECTOR = 'attackProtectorId'
const SOURCE_KEYS = new Set(['sourceId', PROTECTOR, 'hostId', 'facingId', 'eventSourceId'])
const SIDE_KEYS = new Set(['owner', 'applier', 'controller', 'boardOwner', 'sourceOwner', 'recipient'])
const SETS = new Set(['tags', 'intrinsicTags', 'permanentTags', 'auraTags', 'links', 'members', 'usedSummonKeys'])
const LINKS = 'links'
const INSTANCE = 'instanceId'
const MASKED = 'masked'
const SELF = 'self'
const OTHER = 'other'
const REFERENCE = 'reference'
const LAST_SLOT = 'lastSlot'
const PLACED_SLOTS = 'placedSlots'
const OBJECT_KEYS = /^(?:id|choiceId|members|cardIds?|.*CardIds?|evolvesOnDeathTo|nextProjectId|oncePerGameKey)$/
const PATH_KEYS = new Set(['path', 'effectPath'])
const REACTIONS = new Set(['turnReactions', 'nextTurnStartEffects'])

export function stateDictionary(frozen?: string[], spatial = false, objects = false, structured = false): StateDictionary {
  // A new combination of fields in a match must not change a checkpoint's schema.
  const columns = frozen?.slice() ?? []
  const ids = new Map(columns.map((name, i) => [name, i]))
  if (ids.size !== columns.length) throw new Error('Duplicate observation column')

  return { columns, spatial, objects, structured, trainedWidth: frozen?.length, index(path) {
    const id = ids.get(path)
    if (id !== undefined) return id
    ids.set(path, columns.length)
    return columns.push(path) - 1
  } }
}

type Values = Map<number, number>
export type Snapshot = Map<number, Values>
const escapeKey = (s: string) => s.replaceAll('~', '~0').replaceAll('/', '~1').replaceAll('=', '~2')

// Input is always the acting side's planning view. Only local addresses cross
// this boundary. Never serialize a BattleState, a raw instance ID or a queue.
export type ObjectWriter = (token: number, prefix: string, fields: object, side?: PlayerIndex) => void
export function observe(view: BattleState, owner: PlayerIndex, zones: Entities['zones'], dictionary: StateDictionary,
  edges?: RelationEdge[], extend?: (write: ObjectWriter, before: Snapshot) => void, byId?: Map<number, number>) {
  const sides = [owner, opponent(owner)]
  const snapshot: Snapshot = new Map()
  let baseline: Snapshot | undefined
  const addresses = new Map<number, string>()
  const boardTokens = new Map<number, number>()
  const concealed = new Set<number>()
  const sources = new Set<string>()
  const sideName = (id: number) => id === owner ? SELF : OTHER
  const handVisible = (side: number) => side === owner || view.players[owner].opponentHandRevealed
  for (const side of sides) {
    const player = view.players[side]
    const prefix = sideName(side) + '.'
    addresses.set(heroPowerInstanceId(side), prefix + 'hero')
    byId?.set(heroPowerInstanceId(side), zones[side === owner ? 0 : 1][0])
    if (player.project) addresses.set(player.project.instanceId, prefix + 'project')
    player.board.forEach((unit, slot) => {
      if (!unit) return
      const place = dictionary.spatial ? prefix + 'board' : prefix + 'board.' + boardPosition(side, slot, player.board.length)
      if (dictionary.spatial) {
        const token = zones[side === owner ? 0 : 1][slot + 1]
        boardTokens.set(unit.instanceId, token)
        for (const gear of unit.equipment ?? []) boardTokens.set(gear.instanceId, token)
      }
      addresses.set(unit.instanceId, place)
      if (side !== owner && unit.concealedCost !== undefined) concealed.add(unit.instanceId)
      unit.equipment?.forEach((gear, i) => addresses.set(gear.instanceId, place + '.gear.' + i))
    })
    if (handVisible(side)) player.hand.forEach((entry, i) => addresses.set(entry.instanceId, prefix + 'hand.' + i))
    player.graveyard.forEach((entry, i) => addresses.set(entry.instanceId, prefix + 'grave.' + i))
    player.exile.forEach((entry, i) => addresses.set(entry.instanceId, prefix + 'exile.' + i))
  }

  function write(token: number, prefix: string, fields: object, side = owner) {
    const previous = snapshot.get(token)
    const values = previous && previous !== baseline?.get(token) ? previous : new Map<number, number>(previous)
    snapshot.set(token, values)
    function put(name: string, value = 1) {
      const index = dictionary.index(name)
      if (values.has(index)) throw new Error('Duplicate observation ' + name)
      values.set(index, value)
    }
    function address(id: number, origin = true) {
      if (dictionary.structured) {
        const place = addresses.get(id)
        if (!place || (origin && concealed.has(id))) return undefined
        const source = byId?.get(id)
        const pair = token + '/' + source
        if (origin && edges && source !== undefined && !sources.has(pair)) {
          sources.add(pair)
          effectRelation(edges, token, source, EFFECT_EDGE.SOURCE)
        }
        // The edge identifies the visible copy. Zone order is not a category.
        return place.replace(/\.\d+$/, '')
      }
      const target = boardTokens.get(id)
      if (edges && target !== undefined) referenceEdge(edges, token, target, BOARD_REFERENCE.SOURCE)

      return addresses.get(id)
    }
    function visit(value: unknown, path: string, key: string, binding?: ReturnType<typeof targetBindings>) {
      if (value === undefined) return
      if (dictionary.objects && (OBJECT_KEYS.test(key) || OMITTED_FIELDS.has(key))) return
      if (binding) value = binding(key, value) ?? value
      if (dictionary.objects && PATH_KEYS.has(key) && typeof value === 'string') {
        value = value.split('/').map(part => /^\d+$/.test(part) ? part : '*').join('/')
      }
      if (dictionary.spatial && (key === LAST_SLOT || key === PLACED_SLOTS)) {
        const last = key === LAST_SLOT
        const board = last ? side : view.pendingSummon!.boardOwner
        const slots = last ? [value] : value
        if (!Array.isArray(slots)) throw new Error('Invalid slot reference')
        put(path + '/#', slots.length + 1)
        for (const slot of slots) {
          const target = zones[board === owner ? 0 : 1][slot + 1]
          if (!Number.isInteger(slot) || slot < 0 || target === undefined) throw new Error('Invalid board reference')
          if (edges) referenceEdge(edges, token, target, last ? BOARD_REFERENCE.LAST : BOARD_REFERENCE.PLACED)
        }
        return
      }
      if (typeof value === 'number' && SIDE_KEYS.has(key)) {
        if (dictionary.structured && dictionary.trainedWidth === undefined) {
          for (const name of [SELF, OTHER]) dictionary.index(path + '=' + JSON.stringify(name))
        }
        value = sideName(value)
      }
      if (typeof value === 'number' && SOURCE_KEYS.has(key)) value = address(value, key !== PROTECTOR) ?? MASKED
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw new Error('Invalid observation ' + path)
        put(path, value >= 0 ? value + 1 : value)
      } else if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        put(path + '=' + JSON.stringify(value))
      } else if (Array.isArray(value)) {
        put(path + '/#', value.length + 1)
        if (SETS.has(key)) {
          const entries = value.map(item => key === LINKS ? address(item, false) ?? MASKED : item)
          const counts = new Map<string, number>()
          for (const item of entries) counts.set(item, (counts.get(item) ?? 0) + 1)
          for (const [item, count] of counts) put(path + '=' + JSON.stringify(item), count)
        } else value.forEach((item, i) => visit(item, path + '/' + i, '',
          binding && REACTIONS.has(key) ? targetBindings() : binding))
      } else if (typeof value === 'object') {
        const source = value as { instanceId?: number; owner?: number; concealed?: boolean }
        if (source.instanceId !== undefined && source.owner !== undefined) {
          if (source.owner !== owner && (source.concealed || concealed.has(source.instanceId) || !addresses.has(source.instanceId))) {
            put(path + '/' + MASKED)
            return
          }
          visit(address(source.instanceId), path + '/' + REFERENCE, REFERENCE)
        }
        const entries = Object.entries(value)
        if (binding) entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        for (const [name, child] of entries) {
          if (name !== INSTANCE) visit(child, path + '/' + escapeKey(name), name, binding)
        }
      } else throw new Error('Unsupported observation ' + path)
    }
    visit(fields, prefix, '', dictionary.objects ? targetBindings() : undefined)
  }

  function reactions(steps?: TriggerStep[]) {
    return steps?.map(({ trigger, effects, source, context, path, owner: recipient }) => {
      const sourceOwner = context?.sourceOwner ?? recipient
      if (sourceOwner !== owner && (source.concealedCost !== undefined || concealed.has(source.instanceId))) {
        return { masked: true }
      }

      return { trigger, effects, path, recipient, source: { ...source, owner: sourceOwner } }
    })
  }
  for (const [i, side] of sides.entries()) {
    const hero = zones[i][0]
    const player = view.players[side]
    const { board, hand, deck, exile, graveyard, heroId: _hero, strategyId: _strategy, deckId: _deck,
      mulliganDone: _mulligan, turnReactions, nextTurnStartEffects, summonedByCard, usedSummonKeys, ...playerState } = player
    const hideHistory = dictionary.objects || (i > 0 && concealed.size > 0)
    write(hero, 'player', {
      ...playerState, active: view.active === side, starting: view.startingPlayer === side,
      turnReactions: reactions(turnReactions), nextTurnStartEffects: reactions(nextTurnStartEffects),
      summonedByCard: hideHistory ? undefined : summonedByCard, usedSummonKeys: hideHistory ? undefined : usedSummonKeys,
      deckCount: deck.length, handCount: hand.length, graveCount: graveyard.length, exileCount: exile.length,
    })
    board.forEach((unit, slot) => {
      if (!unit) return
      const token = zones[i][slot + 1]
      if (concealed.has(unit.instanceId)) {
        write(token, 'unit', { concealedCost: unit.concealedCost, attacked: unit.attacked,
          summonedTurn: unit.summonedTurn, links: unit.links, attackProtectorId: unit.attackProtectorId })
        return
      }
      const { statModifiers: _statModifiers, ...base } = unit
      // Use the same breakdown as the card tooltip, including aura/position/equipment origins.
      const modifiers = getStatModifiers(view, unit, owner)
      write(token, 'unit', { ...base, statModifiers: modifiers.length ? modifiers : undefined })
    })
    function pile(entries: BattleCard[], group: number, name: string) {
      entries.forEach((card, j) => {
        const token = zones[group][j]
        // After a move the pile may be longer than the pre-action token list.
        if (token === undefined) write(hero, 'arrival/' + name + '/' + j, card, side)
        else write(token, name, card, side)
      })
    }
    if (side === owner) {
      pile(hand, HAND, 'hand')
      if (!dictionary.objects) write(hero, 'deck', deckComposition(deck))
    } else if (handVisible(side)) write(hero, 'revealed', hand, side)
    pile(graveyard, PILES + i * 2, 'grave')
    pile(exile, PILES + i * 2 + 1, 'exile')
  }
  const hero = zones[0][0]
  const { players: _players, customCards: _cards, afterMulligan: _opening, hooks: _hooks,
    deferOpponentChoices: _defer, history: _history, seed: _seed, randomState: _rng, nextInstanceId: _next,
    events: _events, actionSteps: _queue, pendingSummon: _summon, pendingChoice: _choice,
    active: _active, startingPlayer: _starter, result, turn, phase, allowedVictorySources,
    valueModifiers, costModifiers, ...unclassified } = view
  // Require a visibility decision for each new top-level field before collecting data.
  const checked: Record<keyof typeof unclassified, never> = unclassified
  if (Object.keys(checked).length) throw new Error('Unclassified battle fields: ' + Object.keys(checked).join(', '))
  write(hero, 'battle', { turn, phase, allowedVictorySources, valueModifiers, costModifiers,
    winner: result && (result.winner === null ? null : sideName(result.winner)), reason: result?.reason })
  if (view.pendingSummon) {
    const { controller, boardOwner, remaining, placedSlots, replace, transform, source, cardId, statSource, entry } = view.pendingSummon
    const details = controller === owner ? { cardId, transform, statSource, entry,
      source: source?.concealedCost === undefined || source.owner === owner ? source : undefined } : {}
    write(hero, 'summon', { controller, boardOwner, remaining, placedSlots, replace, ...details }, boardOwner)
  }
  if (view.pendingChoice) {
    const { owner: actor, step } = view.pendingChoice
    const details = actor === owner && 'trigger' in step ? { trigger: step.trigger, path: step.path,
      sourceId: step.source.instanceId, repeat: step.context?.repeatProgress, nextMoveIndex: step.context?.nextMoveIndex } : {}
    write(hero, 'choice', { owner: actor, kind: step.kind, ...details })
  }

  // Choice-only fields have no counterpart after a move. Keep the original
  // snapshot for outcome deltas and copy only tokens extended by the graph.
  if (extend) {
    baseline = new Map(snapshot)
    extend(write, baseline)
  }

  return snapshot
}

// Deck order and the order of copies with different buffs are private.
function deckComposition(deck: BattleCard[]) {
  const counts: Record<string, number> = Object.create(null)
  const modified: { cardId: string; [key: string]: unknown }[] = []
  for (const { cardId, instanceId: _id, ...extras } of deck) {
    counts[cardId] = (counts[cardId] ?? 0) + 1
    if (Object.keys(extras).length) modified.push({ cardId, ...extras })
  }
  modified.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))

  return { counts, modified }
}

export function stateRows(current: Snapshot, before?: Snapshot): StateRows {
  const rows: StateRows = []
  for (const token of new Set([...current.keys(), ...(before?.keys() ?? [])])) {
    const values = current.get(token), previous = before?.get(token)
    const fields: number[] = []
    for (const [key, value] of values ?? []) {
      const delta = value - (previous?.get(key) ?? 0)
      if (delta) fields.push(key, delta)
    }
    for (const [key, value] of previous ?? []) if (!values?.has(key)) fields.push(key, -value)
    if (fields.length) rows.push([token, fields])
  }

  return rows
}
