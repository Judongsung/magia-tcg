import { BATTLE_ACTION, BATTLE_RULES, COMBAT_TAGS } from '../../../src/constants/battle/rules.ts'
import { CARD_TYPES } from '../../../src/constants/cards/definition.ts'
import { CARD_ZONE, EFFECT, EFFECT_TARGET, EQUIPMENT_HOST_KEY } from '../../../src/constants/cards/effects.ts'
import { summonCapacity, unitPlacementSlots, usesWholeBoard } from '../../../src/game/battle/board/board.ts'
import { hasActiveTaunt } from '../../../src/game/battle/board/concealment.ts'
import { designatedSlot } from '../../../src/game/battle/board/positions.ts'
import { cardStatBonus } from '../../../src/game/battle/board/statModifiers.ts'
import { pileName } from '../../../src/game/battle/board/zones.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import { heroCanBeAttacked } from '../../../src/game/battle/hooks.ts'
import { effectOwner, opponent } from '../../../src/game/battle/players.ts'
import { conditionsMet, matchesCard, matchesUnit } from '../../../src/game/battle/resolution/conditions.ts'
import { baseUnitStats, equipmentBonus, type CardDefinition, type CardEffect } from '../../../src/game/cards/definition.ts'
import type { BattleAction, BattleCard, BattlePlayer, BattleState, PlayerIndex } from '../../../src/game/battle/types.ts'
import { selfAura } from './selfAura.ts'

export interface ReadyAttacks {
  ids: Set<number>
  damage: number
}

function canReachHero(state: BattleState, owner: PlayerIndex, card: CardDefinition) {
  const defender = opponent(owner)
  if (!heroCanBeAttacked(state, defender)) return false

  return card.ignoresTaunt || !state.players[defender].board.some(unit => unit && unit.health > 0
    && (card.ignoresStealth || !unit.tags.includes(COMBAT_TAGS.STEALTH)) && hasActiveTaunt(unit))
}

// A search may look at the composition of our own piles, never their order.
// Only name a unit when the search specifies it or the player selected it.
function returnedCards(player: BattlePlayer, effect: CardEffect, selected: (number | string)[], sourceId: number) {
  if (effect.type === EFFECT.MOVE_CARD) {
    const pool = effect.allowExileRecovery ? [...player.graveyard, ...player.exile] : player.graveyard

    return selected.flatMap(id => pool.filter(entry => entry.instanceId === id))
  }
  if (effect.type !== EFFECT.SEARCH_CARD || !effect.cardId) return []

  const entries: BattleCard[] = []
  for (const zone of new Set(effect.fromZones)) {
    if (!pileName(zone) || (zone === CARD_ZONE.EXILE && !effect.allowExileRecovery)) continue
    const matches = player[zone].filter(c => c.cardId === effect.cardId && c.instanceId !== sourceId)
    if (matches.length > 1 && matches.some(c => c.statModifiers?.length)) return []
    entries.push(...matches)
    if (!effect.combineSearchZones && entries.length >= (effect.amount ?? 1)) break
  }
  if (effect.combineSearchZones && entries.length > 1 && entries.some(c => c.statModifiers?.length)) return []

  return entries.slice(0, effect.amount ?? 1)
}

// An estimate for the policy, not a guarantee of a win. Do not roll RNG, run
// effects or materialize a future board. Only count attacks available now and
// damage added by this action, using the same target IDs as the legal moves.
export function turnDamage(state: BattleState, owner: PlayerIndex, ready: ReadyAttacks, action: BattleAction,
  source?: BattleCard) {
  const own = state.players[owner]
  const cards = battleCards(state)
  const played = source ? cards.get(source.cardId) : undefined
  const direct = action.type === BATTLE_ACTION.SUMMON ? played : undefined
  const hostId = action.type === BATTLE_ACTION.EQUIP ? action.choices?.[played?.equip?.targetKey ?? EQUIPMENT_HOST_KEY] : undefined
  const charging = direct?.tags.includes(COMBAT_TAGS.CHARGE) && canReachHero(state, owner, direct)
  let extra = direct && charging ? baseUnitStats(direct, undefined, cardStatBonus(source)).attack : 0
  let added = Number(!!direct)
  let space = summonCapacity(state, own) - added
  const used = new Set<number>()
  const reservedSlots = new Set<number>()

  function equip(attack: number) {
    if (typeof hostId !== 'number' || !ready.ids.has(hostId)) return
    const equipment = own.board.find(unit => unit?.instanceId === hostId)?.equipment ?? []
    const removed = equipment.length >= BATTLE_RULES.EQUIPMENT_LIMIT ? equipment[0] : undefined

    extra += attack
    if (removed) extra -= equipmentBonus(cards.get(removed.cardId)!, cardStatBonus(removed)).attack ?? 0
  }

  function buff(effect: CardEffect, targets: (number | string)[], attack: number, referenced?: (number | string)[]) {
    if (effect.target === EFFECT_TARGET.SELF && charging) extra += attack
    if (!attack || !ready.ids.size) return
    for (const unit of own.board) {
      if (!unit || !ready.ids.has(unit.instanceId) || !matchesUnit(state, unit, effect.filter)) continue
      const id = unit.instanceId
      if (referenced && !referenced.includes(id)) continue
      if (effect.target === EFFECT_TARGET.FRIENDLY_UNITS
        || effect.target === EFFECT_TARGET.OTHER_FRIENDLY_UNITS && id !== source?.instanceId
        || effect.target === EFFECT_TARGET.EQUIPPED_HOST && id === hostId
        || targets.includes(id)) extra += attack
    }
  }

  function summon(effect: CardEffect, targets: (number | string)[]) {
    const created = effect.type === EFFECT.SUMMON
    if (space <= 0 || effectOwner(owner, effect.side) !== owner || effect.copySourceStats) return
    if (effect.oncePerGameKey && own.usedSummonKeys.includes(effect.oncePerGameKey)) return
    const entries = created ? [undefined] : returnedCards(own, effect, targets, source?.instanceId ?? 0)
    for (const entry of entries) {
      if (!space || (entry && used.has(entry.instanceId))) continue
      const id = entry?.cardId ?? effect.cardId
      if (!id) continue
      const card = cards.get(id)!
      if (card.type !== CARD_TYPES.UNIT || (!created && !matchesCard(card, effect.filter))) continue
      if (!effect.bypassAdmission && !conditionsMet(state, owner, card.admissionConditions)) continue
      const fixed = designatedSlot(state, owner, card.id)
      if (fixed !== undefined && (own.board[fixed] || reservedSlots.has(fixed)
        || (action.type === BATTLE_ACTION.SUMMON && action.slot === fixed))) continue
      const whole = usesWholeBoard(card)
      if (whole && (!unitPlacementSlots(state, own, card).length || space !== own.board.length)) continue
      const count = created && !whole && fixed === undefined ? Math.min(space, effect.amount ?? 1) : 1
      added += count
      space = whole ? 0 : space - count
      if (entry) used.add(entry.instanceId)
      if (fixed !== undefined) reservedSlots.add(fixed)
      const transform = effect.summonTransform
      if (!card.tags.includes(COMBAT_TAGS.CHARGE) && !transform?.grantTags?.includes(COMBAT_TAGS.CHARGE)) continue
      if (canReachHero(state, owner, card)) extra += count * baseUnitStats(card, transform, cardStatBonus(entry)).attack
    }
  }

  function total(directDamage: number) {
    const health = state.players[opponent(owner)].health
    if (directDamage >= health || ready.damage >= health || directDamage + extra <= 0) return directDamage

    let damage = ready.damage + directDamage + extra

    // Playing a card can disable an existing attacker's hand or board aura.
    if ((added || played) && damage >= health) {
      for (const unit of own.board) {
        if (!unit?.derivedAttack || !ready.ids.has(unit.instanceId)) continue
        const card = cards.get(unit.cardId)!
        if (!card.auras?.length) continue
        const before = selfAura(state, owner, card, 0, null)
        const after = selfAura(state, owner, card, added, played ?? null)
        damage -= Math.max(0, before.attack - after.attack)
      }
    }

    return damage
  }

  return { buff, equip, summon, total }
}
