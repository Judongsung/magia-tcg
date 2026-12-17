import { COMBAT_TAGS, GRANTABLE_TAGS, HERO_TARGET, PLAYER_INDEX, PLAYER_INDICES } from '../../src/constants/battle/rules.ts'
import { CARD_RULE_GROUPS } from '../../src/constants/cards/definition.ts'
import { EFFECT_TARGET } from '../../src/constants/cards/effects.ts'
import { battleCards } from '../../src/game/battle/cards/cardCatalog.ts'
import { effectiveCardCost } from '../../src/game/battle/cards/cardCost.ts'
import type { BattleCard, BattleState, BattleUnit, PlayerIndex, StatusStore } from '../../src/game/battle/types.ts'
import { opponent } from '../../src/game/battle/players.ts'
import { findHero } from '../../src/game/heroes/registry.ts'
import { getGameText } from '../../src/locales/index.ts'
import { battleCardView, battlePowerText, expectedUnitStats } from '../../src/locales/battleAbility.ts'

const text = getGameText()
export const { PLAYER, OPPONENT } = PLAYER_INDEX
export const HAND = 'H'
const BOARD = ['A', 'E']
const GRAVE = ['G', 'EG']
const EXILE = ['X', 'EX']
const SIDE = ['You', 'Foe']
const VISIBLE_TAGS = new Set<string>([...GRANTABLE_TAGS, ...CARD_RULE_GROUPS])

function relative(owner: PlayerIndex, viewer: PlayerIndex) {
  return owner === viewer ? PLAYER : OPPONENT
}

function statuses(store?: StatusStore) {
  return Object.entries(store ?? {}).map(([key, v]) => ' ' + key + v.stacks).join('')
}

export function boardRef(state: BattleState, id: number, viewer: PlayerIndex = PLAYER) {
  for (const owner of PLAYER_INDICES) {
    const index = state.players[owner].board.findIndex(unit => unit?.instanceId === id)
    if (index >= 0) return BOARD[relative(owner, viewer)] + (index + 1)
  }
}

export function targetRef(state: BattleState, value: number | string, viewer: PlayerIndex = PLAYER) {
  if (value === HERO_TARGET) return HERO_TARGET
  if (value === EFFECT_TARGET.FRIENDLY_HERO) return 'self'
  if (typeof value === 'string') return value

  const slot = boardRef(state, value, viewer)
  if (slot) return slot
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    if (player.project?.instanceId === value) return BOARD[relative(owner, viewer)] + 'P'
    const equipped = player.board.findIndex(unit => unit?.equipment?.some(c => c.instanceId === value))
    if (equipped >= 0) return BOARD[relative(owner, viewer)] + (equipped + 1) + 'Q'
    const zones = [[GRAVE[relative(owner, viewer)], player.graveyard], [EXILE[relative(owner, viewer)], player.exile]] as const
    for (const [prefix, entries] of zones) {
      const index = entries.findIndex(x => x.instanceId === value)
      if (index >= 0) return prefix + (index + 1)
    }
  }
  const hand = state.players[viewer].hand.findIndex(x => x.instanceId === value)

  return hand >= 0 ? HAND + (hand + 1) : undefined
}

function unitText(unit: BattleUnit, state: BattleState, viewer: PlayerIndex) {
  const tags = unit.tags.filter(tag => VISIBLE_TAGS.has(tag))
  const links = unit.links?.map(id => boardRef(state, id, viewer)).filter(Boolean)
  const equipment = unit.equipment?.map(c => c.cardId)
  const health = unit.tags.includes(COMBAT_TAGS.INSCRUTABLE) ? '?' : unit.health

  return [unit.attack + '/' + health, ...tags, ...equipment ?? [], links?.length && 'links=' + links.join(','),
    statuses(unit.statuses)].filter(Boolean).join(' ')
}

export function describe(state: BattleState, owner: PlayerIndex, entry: BattleCard, viewer: PlayerIndex = PLAYER) {
  if (owner !== viewer && entry.concealedCost !== undefined) return 'unknown'

  const card = battleCards(state).get(entry.cardId)!
  const inHand = state.players[owner].hand.includes(entry)
  const cost = inHand ? effectiveCardCost(entry, card, state, owner) : card.cost
  const stats: { attack?: number; health?: number } = expectedUnitStats(state, owner, card, entry)
  const value = 'attacked' in entry ? unitText(entry as BattleUnit, state, viewer)
    : [cost + 'm', stats.attack !== undefined && stats.attack + '/' + stats.health,
      ...card.tags.filter(tag => VISIBLE_TAGS.has(tag))].filter(Boolean).join(' ')

  return [card.id, value, entry.discardAtTurnEnd && 'expires', entry.returnTurn && 'return T' + entry.returnTurn].filter(Boolean).join(' ')
}

export function inspect(state: BattleState, ref: string, localized = false, viewer: PlayerIndex = PLAYER) {
  const key = ref.toUpperCase()
  for (const owner of PLAYER_INDICES) {
    const player = state.players[owner]
    if (key === BOARD[relative(owner, viewer)]) {
      const hero = findHero(player.heroId)!
      const power = localized ? battlePowerText(state, owner, hero, text).text : JSON.stringify(hero.power)

      return [hero.id, hero.power.cost + 'm', power].join(' ')
    }
    const equipment = player.board.flatMap(unit => unit && (owner === viewer || unit.concealedCost === undefined) ? unit.equipment ?? [] : [])
    const entries = [...player.board, ...equipment, player.project, ...player.graveyard, ...player.exile, ...(owner === viewer ? player.hand : [])]
    const entry = entries.find(x => x && targetRef(state, x.instanceId, viewer) === key)
    if (!entry) continue
    const summary = describe(state, owner, entry, viewer)
    if (owner !== viewer && entry.concealedCost !== undefined) return summary
    const card = battleCards(state).get(entry.cardId)!
    const { id: _id, artUrl: _url, artCrop: _crop, discoveryOrder: _order, ...rules } = card

    return summary + ' ' + (localized ? battleCardView(state, owner, card, text).copy.text : JSON.stringify(rules))
  }

  throw new Error('Use a visible card ref or A/E for a hero.')
}

export function pile(state: BattleState, zone: 'deck' | 'graveyard' | 'exile', viewer: PlayerIndex = PLAYER) {
  if (zone === 'deck') {
    const counts = new Map<string, number>()
    for (const card of state.players[viewer].deck) {
      const label = describe(state, viewer, card, viewer)
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }

    return [...counts.keys()].sort().map(name => name + ' ×' + counts.get(name)).join('\n') || '-'
  }

  return PLAYER_INDICES.map(owner => SIDE[relative(owner, viewer)] + ' ' + state.players[owner][zone].map(card =>
    targetRef(state, card.instanceId, viewer) + ' ' + describe(state, owner, card, viewer)).join(' | ')).join('\n')
}

// Only include explicitly visible fields. Never serialize the simulation view, logs or internal IDs.
export function visibleRows(state: BattleState, viewer: PlayerIndex = PLAYER) {
  const rows: string[] = []
  for (const owner of [opponent(viewer), viewer]) {
    const p = state.players[owner]
    const project = p.project
    const goal = project && battleCards(state).get(project.cardId)?.project?.goal
    const info = project ? project.cardId + ' ' + project.progress + '/' + goal + (project.completed ? ' done' : '') : ''
    rows.push([SIDE[relative(owner, viewer)], p.heroId, 'HP' + p.health + '/' + p.maxHealth, 'M' + p.mana + '/' + p.maxMana,
      'D' + p.deck.length, 'H' + p.hand.length, statuses(p.statuses), info].filter(Boolean).join(' '))
    rows.push(p.board.map((u, i) => u && BOARD[relative(owner, viewer)] + (i + 1) + ' ' + describe(state, owner, u, viewer)).filter(Boolean).join(' | ') || SIDE[relative(owner, viewer)] + ' board -')
  }
  const own = state.players[viewer]
  const enemy = state.players[opponent(viewer)]
  rows.push(own.hand.map((entry, i) => HAND + (i + 1) + ' ' + describe(state, viewer, entry, viewer)).join(' | ') || 'Hand -')
  if (own.opponentHandRevealed) rows.push('Revealed ' + enemy.hand.map(card => describe(state, opponent(viewer), card, viewer)).join(' | '))

  return rows
}
