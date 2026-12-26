import { CARD_ZONE } from '../../../src/constants/cards/effects.ts'
import { planningPosition } from '../../../src/game/ai/planning.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../../src/game/battle/cards/cardCost.ts'
import { applyBattleAction, type BattleAction, type BattleState, type PlayerIndex } from '../../../src/game/battle/index.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import type { BattleCard, BattleUnit } from '../../../src/game/battle/types.ts'
import type { Entities } from './entities.ts'
import { observe, stateRows, type Snapshot, type StateDictionary } from './observation.ts'

const { BOARD, HAND, GRAVEYARD, EXILE } = CARD_ZONE
const ZONES = [BOARD, HAND, GRAVEYARD, EXILE] as const
const PUBLIC = ['mana', 'maxMana', 'hand', 'deck', 'graveyard', 'exile', 'scheduledReturns',
  'projectActive', 'projectProgress', 'projectComplete', 'boardAttack', 'boardHealth']
export const RESOURCE_COLUMNS = [...PUBLIC, ...PUBLIC.map(key => 'enemy.' + key), 'handCost', 'handAttackBonus', 'handHealthBonus']
export const OBJECT_COLUMNS = ['toBoard', 'toHand', 'toGraveyard', 'toExile', 'leftView', 'changedSide',
  'attack', 'health', 'derivedAttack', 'derivedHealth', 'tagsAdded', 'tagsRemoved', 'cost', 'returnIn',
  'newBoardCards', 'newBoardAttack', 'newBoardHealth', 'newHandCards', 'newHandCost']
const ARRIVALS = OBJECT_COLUMNS.indexOf('newBoardCards')
const HAND_GROUP = 2
const FIRST_PILE = 3

interface Visible {
  side: number
  zone: typeof ZONES[number]
  index?: number
  attack: number
  health: number
  derivedAttack: number
  derivedHealth: number
  tags: string[]
  cost: number
  returnIn: number
}

// Instance IDs only join the two snapshots. The file contains local token indices and numeric changes.
export function snapshot(state: BattleState, owner: PlayerIndex, zones?: Entities['zones']) {
  const { view } = planningPosition(state, owner)
  const cards = battleCards(view)
  const visible = new Map<number, Visible>()
  const resources: number[] = []
  let handCost = 0, handAttack = 0, handHealth = 0
  for (const [side, playerId] of [owner, opponent(owner)].entries()) {
    const player = view.players[playerId]
    let boardAttack = 0, boardHealth = 0
    function include(entry: BattleCard, zone: Visible['zone'], index?: number, unit?: BattleUnit) {
      if (zones && index === undefined) throw new Error('Missing pre-action entity')
      const held = zone === HAND
      const bonus = held && cardStatBonus(entry)
      const attack = unit?.attack ?? (bonus ? bonus.attack : 0)
      const health = unit?.health ?? (bonus ? bonus.health : 0)
      const cost = held ? effectiveCardCost(entry, cards.get(entry.cardId)!, view, owner) : 0
      if (held) {
        handCost += cost
        handAttack += attack
        handHealth += health
      }
      visible.set(entry.instanceId, { side, zone, index, attack, health, cost, tags: unit?.tags ?? [],
        derivedAttack: unit?.derivedAttack ?? 0, derivedHealth: unit?.derivedHealth ?? 0,
        returnIn: entry.returnTurn === undefined ? 0 : Math.max(0, entry.returnTurn - view.turn) })
    }
    player.board.forEach((unit, slot) => {
      if (!unit) return
      include(unit, BOARD, zones?.[side][slot + 1], unit)
      boardAttack += unit.attack
      boardHealth += unit.health
    })
    if (playerId === owner) player.hand.forEach((entry, i) => include(entry, HAND, zones?.[HAND_GROUP][i]))
    const piles = FIRST_PILE + side * 2
    player.graveyard.forEach((entry, i) => include(entry, GRAVEYARD, zones?.[piles][i]))
    player.exile.forEach((entry, i) => include(entry, EXILE, zones?.[piles + 1][i]))
    resources.push(player.mana, player.maxMana, player.hand.length, player.deck.length, player.graveyard.length,
      player.exile.length, player.exile.filter(entry => entry.returnTurn !== undefined).length,
      Number(!!player.project), player.project?.progress ?? 0, Number(!!player.project?.completed), boardAttack, boardHealth)
  }
  resources.push(handCost, handAttack, handHealth)
  return { visible, resources, view }
}

export function objectChange(before: Visible, after?: Visible) {
  const moved = before.zone !== after?.zone
  return [
    ...ZONES.map(zone => Number(moved && zone === after?.zone)), Number(!after),
    Number(!!after && after.side !== before.side),
    ...(!after || moved ? [0, 0, 0, 0, 0, 0, 0] : [
      after.attack - before.attack, after.health - before.health,
      after.derivedAttack - before.derivedAttack, after.derivedHealth - before.derivedHealth,
      after.tags.filter(tag => !before.tags.includes(tag)).length,
      before.tags.filter(tag => !after.tags.includes(tag)).length,
      after.cost - before.cost,
    ]),
    (after?.returnIn ?? 0) - before.returnIn,
  ]
}

// Stop at the next decision, even if it belongs to a triggered ability or a pending placement.
export function consequences(start: BattleState, owner: PlayerIndex, moves: BattleAction[], zones: Entities['zones'],
  dictionary?: StateDictionary, initial?: Snapshot) {
  const before = snapshot(start, owner, zones)
  const baseline = initial ?? (dictionary && observe(before.view, owner, zones, dictionary))
  return moves.map(move => {
    const after = snapshot(applyBattleAction(start, owner, move), owner)
    const changes: number[][] = []
    for (const [id, entry] of before.visible) {
      const delta = objectChange(entry, after.visible.get(id))
      if (delta.some(Boolean)) changes.push([entry.index!, ...delta, ...Array(OBJECT_COLUMNS.length - delta.length).fill(0)])
    }

    // Newly visible objects have no pre-action token. Pool by side without imposing a spawn order.
    const arrivals = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]
    for (const [id, entry] of after.visible) {
      if (before.visible.has(id)) continue
      const row = arrivals[entry.side]
      if (entry.zone === BOARD) {
        row[0]++
        row[1] += entry.attack
        row[2] += entry.health
      } else if (entry.zone === HAND) {
        row[3]++
        row[4] += entry.cost
      }
    }
    arrivals.forEach((row, side) => {
      if (row.some(Boolean)) changes.push([zones[side][0], ...Array(ARRIVALS).fill(0), ...row])
    })

    const state = dictionary && stateRows(observe(after.view, owner, zones, dictionary), baseline)
    return { resources: after.resources.map((value, i) => value - before.resources[i]), changes, ...(state && { state }) }
  })
}
