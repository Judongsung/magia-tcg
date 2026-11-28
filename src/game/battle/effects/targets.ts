import { STATUS } from '../../../constants/battleMechanics.ts'
import { COMBAT_TAGS, HERO_TARGET } from '../../../constants/battle.ts'
import { EFFECT_SIDE, EFFECT_TARGET } from '../../../constants/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { matchesCard, matchesUnit } from '../conditions.ts'
import { opponent } from '../setup.ts'
import type { BattleState, BattleUnit, PlayerIndex, TriggerContext } from '../types.ts'
import type { EffectContext } from './types.ts'

export function isChosenTarget(selector: string) {
  return selector.startsWith('chosen') && selector !== EFFECT_TARGET.FRIENDLY_EMPTY_SLOT
}

export function effectOwner(owner: PlayerIndex, side?: string) {
  return side === EFFECT_SIDE.ENEMY ? opponent(owner) : owner
}

export function effectTargetKey(effect: CardEffect, path: string) {
  return effect.targetKey ?? path
}

export function boardUnit(state: BattleState, id: string | number | undefined) {
  for (const player of state.players) {
    const unit = player.board.find(entry => entry && entry.instanceId === id)

    if (unit) return unit
  }
}

export function targetCandidates(
  state: BattleState, owner: PlayerIndex, sourceId: number, selector?: string,
  effect?: CardEffect, context?: TriggerContext,
): (number | string)[] {
  if (!selector) return []

  const player = state.players[owner]
  const source = boardUnit(state, sourceId)
  const allies = player.board.filter(unit => unit && unit.health > 0) as BattleUnit[]
  const enemies = state.players[opponent(owner)].board.filter(unit => unit && unit.health > 0) as BattleUnit[]
  const eligible = (units: BattleUnit[]) => units.filter(unit =>
    (unit.instanceId === sourceId || !unit.tags.includes(COMBAT_TAGS.IMMUNE)) && matchesUnit(unit, effect?.filter))
  const friendly = eligible(allies)
  const enemy = eligible(enemies).filter(unit => !isChosenTarget(selector) || !unit.tags.includes(COMBAT_TAGS.STEALTH))
  const ids = (units: BattleUnit[]) => units.map(unit => unit.instanceId)
  const wounded = (unit: BattleUnit) => unit.health < unit.maxHealth

  switch (selector) {
    case EFFECT_TARGET.SELF: case EFFECT_TARGET.SELF_CARD: return [sourceId]
    case EFFECT_TARGET.EQUIPPED_HOST: return context?.hostId === undefined ? [] : [context.hostId]
    case EFFECT_TARGET.EVENT_SOURCE_UNIT: {
      const unit = boardUnit(state, context?.eventSourceId)

      return unit && (unit.instanceId === sourceId || !unit.tags.includes(COMBAT_TAGS.IMMUNE)) ? [unit.instanceId] : []
    }
    case EFFECT_TARGET.BRANCH_TARGET: return context?.branchTarget === undefined ? [] : [context.branchTarget]
    case EFFECT_TARGET.FRIENDLY_HERO: return [EFFECT_TARGET.FRIENDLY_HERO]
    case EFFECT_TARGET.ENEMY_HERO: return [HERO_TARGET]
    case EFFECT_TARGET.FRIENDLY_UNITS: case EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT: return ids(friendly)
    case EFFECT_TARGET.OTHER_FRIENDLY_UNIT: case EFFECT_TARGET.OTHER_FRIENDLY_UNITS: return ids(friendly.filter(u => u.instanceId !== sourceId))
    case EFFECT_TARGET.ENEMY_UNITS: case EFFECT_TARGET.CHOSEN_ENEMY_UNIT: case EFFECT_TARGET.RANDOM_ENEMY_UNIT: return ids(enemy)
    case EFFECT_TARGET.RANDOM_ENEMY: case EFFECT_TARGET.CHOSEN_ENEMY: return [...ids(enemy), HERO_TARGET]
    case EFFECT_TARGET.ENEMY_OR_DAMAGED_HERO: return player.health < player.maxHealth ? [...ids(enemy), EFFECT_TARGET.FRIENDLY_HERO] : ids(enemy)
    case EFFECT_TARGET.CHOSEN_DAMAGED_FRIENDLY_UNIT: case EFFECT_TARGET.DAMAGED_FRIENDLY_UNITS: return ids(friendly.filter(wounded))
    case EFFECT_TARGET.RECOVERABLE_FRIENDLY: return ids(friendly.filter(u => wounded(u) || Object.keys(u.statuses ?? {}).some(key => key !== STATUS.TECHNOLOGY)))
    case EFFECT_TARGET.POISONED_FRIENDLY: return ids(friendly.filter(u => u.statuses?.poison))
    case EFFECT_TARGET.POISONED_ENEMY: return ids(enemy.filter(u => u.statuses?.poison))
    case EFFECT_TARGET.CONNECTED_ENEMY: return ids(enemy.filter(u => u.links?.length))
    case EFFECT_TARGET.OTHER_UNIT: return ids([...friendly, ...enemy].filter(u => u.instanceId !== sourceId))
    case EFFECT_TARGET.CONNECTED_ALLIES: return ids(friendly.filter(u => source?.links?.includes(u.instanceId)))
    case EFFECT_TARGET.ENEMY_EQUIPMENT: return eligible(enemies).flatMap(u => u.equipment?.map(e => e.instanceId) ?? [])
    case EFFECT_TARGET.FRIENDLY_EQUIPMENT: return friendly.flatMap(u => u.equipment?.map(e => e.instanceId) ?? [])
    case EFFECT_TARGET.GRAVEYARD_UNIT: case EFFECT_TARGET.RANDOM_GRAVEYARD_CARD: case EFFECT_TARGET.EXILED_CARD: {
      const zone = selector === EFFECT_TARGET.EXILED_CARD ? player.exile : player.graveyard

      return zone.filter(entry => {
        const card = cardsById.get(entry.cardId)!

        return (selector !== EFFECT_TARGET.GRAVEYARD_UNIT || card.type === 'unit') && matchesCard(card, effect?.filter)
      }).map(entry => entry.instanceId)
    }
    case EFFECT_TARGET.FRIENDLY_EMPTY_SLOT: return []
    default: throw new Error(`Unknown target selector '${selector}'`)
  }
}

export function resolvedIds(context: EffectContext, secondary = false) {
  const { state, owner, source, effect, path, choices } = context
  const selector = secondary ? effect.secondaryTarget : effect.target
  const planned = secondary ? context.secondaryIds : context.targetIds

  if (planned) return planned
  if (selector && isChosenTarget(selector)) {
    const key = secondary ? effect.secondaryTargetKey ?? path + '/secondary' : effectTargetKey(effect, path)

    return choices[key] === undefined ? [] : [choices[key]]
  }

  return targetCandidates(state, owner, source.instanceId, selector, effect, context.context)
}

export function unitTargets(context: EffectContext, secondary = false) {
  return resolvedIds(context, secondary).flatMap(id => {
    const unit = boardUnit(context.state, id)

    return unit && (id === context.source.instanceId || !unit.tags.includes(COMBAT_TAGS.IMMUNE)) ? [unit] : []
  })
}
