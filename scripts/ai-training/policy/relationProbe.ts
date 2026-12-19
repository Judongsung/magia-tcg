import { decks, officialCards } from '../../../src/catalog/index.ts'
import { BATTLE_ACTION, BATTLE_RULES, PLAYER_INDEX, PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { CARD_TYPES } from '../../../src/constants/cards/definition.ts'
import { AURA_TYPE, CARD_ZONE, EFFECT, EFFECT_TARGET as TARGET, TRIGGER } from '../../../src/constants/cards/effects.ts'
import { FACTION_ORDER } from '../../../src/constants/factions.ts'
import { applyBattleAction, createBattle } from '../../../src/game/battle/index.ts'
import { placeUnit } from '../../../src/game/battle/board/board.ts'
import { refreshAuras } from '../../../src/game/battle/board/auras.ts'
import { calculateBoardAuras } from '../../../src/game/battle/board/calculateBoardAuras.ts'
import { designatedSlot } from '../../../src/game/battle/board/positions.ts'
import { searchCard } from '../../../src/game/battle/effects/cards/searchCard.ts'
import { targetCandidates } from '../../../src/game/battle/effects/targets.ts'
import { publishFriendlyAttack } from '../../../src/game/battle/hooks.ts'
import type { BattleState } from '../../../src/game/battle/types.ts'
import type { CardDefinition, CardEffect } from '../../../src/game/cards/definition.ts'
import { groupIndices, policyActions } from './actions.ts'
import { entityInputs } from './entities.ts'

const { PLAYER, OPPONENT } = PLAYER_INDEX
const { BOARD, EXILE, GRAVEYARD, HAND } = CARD_ZONE
const TARGET_ZONES = {
  [TARGET.FRIENDLY_UNITS]: BOARD, [TARGET.CHOSEN_FRIENDLY_UNIT]: BOARD, [TARGET.CHOSEN_ENEMY_UNIT]: BOARD,
  [TARGET.CHOSEN_HAND_CARD]: HAND, [TARGET.GRAVEYARD_CARD]: GRAVEYARD, [TARGET.GRAVEYARD_UNIT]: GRAVEYARD,
  [TARGET.RANDOM_GRAVEYARD_CARD]: GRAVEYARD, [TARGET.EXILED_CARD]: EXILE,
} as const
const AURA = 'aura'
const EVENT = 'attackEvent'
const SEARCH = 'search'
const SEED = 44
const SUBJECT_SLOT = 0
const SOURCE_SLOT = 1
const HAND_ZONE = 2
const PILE_ZONE = { [GRAVEYARD]: 3, [EXILE]: 4 }
export const probeCards = officialCards.filter(card => FACTION_ORDER.includes(card.faction))

interface Query {
  source: CardDefinition
  kind: string
  zone: typeof BOARD | typeof EXILE | typeof GRAVEYARD | typeof HAND
  effect?: CardEffect
  tag?: string
}

export function* relationQueries(): Generator<Query> {
  for (const source of probeCards) {
    for (const aura of source.auras ?? []) {
      if (aura.type !== AURA_TYPE.STAT || aura.target !== TARGET.OTHER_FRIENDLY_UNITS || !aura.filter?.tag || aura.conditions?.length) continue
      yield { source, kind: AURA, zone: BOARD, tag: aura.filter.tag }
    }
    for (const effect of source.effects) {
      if (effect.trigger === TRIGGER.FRIENDLY_UNIT_ATTACK && effect.eventFilter) {
        yield { source, kind: EVENT, zone: BOARD, effect, tag: effect.eventFilter.tag }
      }
      if (effect.type === EFFECT.SEARCH_CARD) {
        for (const zone of [GRAVEYARD, EXILE] as const) {
          if (effect.fromZones?.includes(zone)) yield { source, kind: SEARCH, zone, effect, tag: effect.filter?.tag }
        }
      }
      const selector = effect.target
      if (effect.filter && selector && Object.hasOwn(TARGET_ZONES, selector)) {
        yield { source, kind: selector, zone: TARGET_ZONES[selector as keyof typeof TARGET_ZONES], effect, tag: effect.filter.tag }
      }
    }
  }
}

export function probeState() {
  let state = createBattle([decks[0], decks[1]], { startingPlayer: PLAYER, seed: SEED })
  for (const side of PLAYER_INDICES) {
    state = applyBattleAction(state, side, { type: BATTLE_ACTION.MULLIGAN, replace: [] })
  }
  for (const side of PLAYER_INDICES) {
    state.players[side].deck = []
    state.players[side].hand = []
  }
  const player = state.players[PLAYER]
  player.mana = BATTLE_RULES.MANA_LIMIT
  player.maxMana = BATTLE_RULES.MANA_LIMIT

  return state
}

// The decision always precedes the label. Never show post-play stats, event registrations
// or search results to the probe. Only the single queried relation is resolved.
export function probeRelation(base: BattleState, query: Query, card: CardDefinition, columns?: string[]) {
  const { source, kind, zone, effect } = query
  if (zone === BOARD && card.type !== CARD_TYPES.UNIT) return
  const state = structuredClone(base)
  const player = state.players[PLAYER]
  const side = kind === TARGET.CHOSEN_ENEMY_UNIT ? OPPONENT : PLAYER
  const origin = { cardId: source.id, instanceId: state.nextInstanceId++ }
  const subject = { cardId: card.id, instanceId: state.nextInstanceId++ }
  const slot = designatedSlot(state, PLAYER, source.id) ?? SOURCE_SLOT

  if (kind === EVENT) placeUnit(state, PLAYER, slot, origin, undefined, false)
  else player.hand.push(origin)
  if (zone === BOARD) {
    placeUnit(state, side, SUBJECT_SLOT, subject, undefined, false)
    const unit = state.players[side].board[SUBJECT_SLOT]!
    if (side === OPPONENT && unit.concealedCost !== undefined) return
    unit.summonedTurn = state.turn - 1
    refreshAuras(state)
  } else player[zone].push(subject)

  const { candidates } = policyActions(state, PLAYER)
  const { entities, rows } = entityInputs(state, PLAYER, candidates, columns)
  const { tokens, zones } = entities
  const a = kind === EVENT ? zones[PLAYER][slot + 1] : zones[HAND_ZONE][0]
  const b = zone === BOARD ? zones[side][SUBJECT_SLOT + 1] : zone === HAND ? zones[HAND_ZONE][1] : zones[PILE_ZONE[zone]][0]
  const inputs = { pair: [tokens[a], tokens[b]], decision: [entities, groupIndices(candidates), [...rows]] }

  if (kind === AURA) {
    player.hand.pop()
    placeUnit(state, PLAYER, SOURCE_SLOT, origin, undefined, false)
    let applies = false
    calculateBoardAuras(state, { unit: player.board[SUBJECT_SLOT]!, add: (_, from) => {
      if (from?.instanceId === origin.instanceId) applies = true
    } })

    return { ...inputs, label: applies }
  }
  if (kind === EVENT) {
    publishFriendlyAttack(state, PLAYER, player.board[SUBJECT_SLOT]!)
    const queued = state.events.some(step => 'source' in step && step.source?.instanceId === origin.instanceId)

    return { ...inputs, label: queued }
  }
  if (kind === SEARCH) {
    // Require a hit even for optional searches. Other zones are empty.
    const found = searchCard.canPlay!(state, PLAYER, { ...effect!, optionalTarget: false })

    return { ...inputs, label: found }
  }
  const targets = targetCandidates(state, PLAYER, origin.instanceId, kind, effect)

  return { ...inputs, label: targets.includes(subject.instanceId) }
}
