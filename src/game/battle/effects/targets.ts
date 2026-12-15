import { randomIndex } from '../random.ts'
import { selectedTargets } from '../resolution/multipleTargets.ts'
import { opponent } from '../players.ts'
import { calculateBoardAuras } from '../board/calculateBoardAuras.ts'
import { canChooseUnit, unitAtSlot } from '../board/board.ts'
import { isChosenTarget, isChosenUnitTarget } from '../../cards/effectSpecs.ts'
import { adjacentAllies, boardUnit, inFormation } from '../board/positions.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { COMBAT_TAGS, HERO_TARGET } from '../../../constants/battle/rules.ts'
import { DEFAULT_UNIT_STAT_COMPARISON, EFFECT_TARGET, TARGET_PREFIX, CHOICE_SUFFIX, UNIT_STAT, type UnitStat } from '../../../constants/cards/effects.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import { effectiveCardCost } from '../cards/cardCost.ts'
import type { CardEffect } from '../../cards/definition.ts'
import { matchesCard, matchesUnit } from '../resolution/conditions.ts'
import type { BattleCard, BattleState, BattleUnit, PlayerIndex, TriggerContext } from '../types.ts'
import type { EffectContext } from './types.ts'

export function effectTargetKey(effect: CardEffect, path: string) {
  return effect.targetKey ?? path
}

function targetQuery(
  state: BattleState, owner: PlayerIndex, sourceId: number, selector: string,
  effect?: Pick<CardEffect, 'filter' | 'comparison' | 'originFilter'>, context?: TriggerContext,
) {
  const player = state.players[owner]
  const allies = player.board.filter(unit => unit && unit.health > 0) as BattleUnit[]
  const enemies = state.players[opponent(owner)].board.filter(unit => unit && unit.health > 0) as BattleUnit[]
  const chosen = isChosenUnitTarget(selector)
  const eligible = (units: BattleUnit[]) => units.filter(unit =>
    (!chosen || canChooseUnit(unit)) && matchesUnit(state, unit, effect?.filter))
  const friendly = eligible(allies)
  const enemy = eligible(enemies).filter(unit => !isChosenTarget(selector) || !unit.tags.includes(COMBAT_TAGS.STEALTH))

  return { state, owner, sourceId, context, player, friendly, enemy, enemies, eligible, selector, effect }
}

type TargetQuery = ReturnType<typeof targetQuery>
type TargetFinder = (query: TargetQuery) => (number | string)[]
type TargetKey = (typeof EFFECT_TARGET)[keyof typeof EFFECT_TARGET]

function ids(units: BattleUnit[]) {
  return units.map(unit => unit.instanceId)
}

function wounded(unit: BattleUnit) {
  return unit.health < unit.maxHealth
}

function unitCardIds(state: BattleState, cards: BattleCard[], filter?: CardEffect['filter'], eligibleIds?: number[]) {
  const definitions = battleCards(state)

  return cards.filter(entry => {
    const card = definitions.get(entry.cardId)!

    return card.type === CARD_TYPES.UNIT && matchesCard(card, filter)
      && (eligibleIds?.includes(entry.instanceId) ?? true)
  }).map(entry => entry.instanceId)
}

const self: TargetFinder = ({ sourceId }) => [sourceId]
const friendlyUnits: TargetFinder = ({ friendly }) => ids(friendly)
const handCards: TargetFinder = ({ state, owner, player, sourceId, selector, effect }) => {
  const filter = effect?.filter
  const useCurrentCost = selector === EFFECT_TARGET.CHOSEN_HAND_CARD
    && (filter?.minCost !== undefined || filter?.maxCost !== undefined)

  return player.hand.filter(entry => {
    if (entry.instanceId === sourceId) return false
    if (!filter) return true

    const card = battleCards(state).get(entry.cardId)!
    const cost = useCurrentCost ? effectiveCardCost(entry, card, state, owner) : card.cost

    return matchesCard(card, filter, cost)
  }).map(entry => entry.instanceId)
}
const handUnits: TargetFinder = ({ state, player, context, effect }) => unitCardIds(state, player.hand, effect?.filter, context?.handAtEvent)
const otherFriendlyUnits: TargetFinder = ({ friendly, sourceId }) => ids(friendly.filter(unit => unit.instanceId !== sourceId))
const enemyUnits: TargetFinder = ({ enemy }) => ids(enemy)
const enemyCharacters: TargetFinder = ({ enemy }) => [...ids(enemy), HERO_TARGET]
const woundedAllies: TargetFinder = ({ friendly }) => ids(friendly.filter(wounded))

const adjacentFriendlyUnits: TargetFinder = ({ state, owner, sourceId, selector, friendly }) =>
  ids(adjacentAllies(state, owner, sourceId, selector).filter(unit => friendly.includes(unit)))

const facingEnemyUnit: TargetFinder = ({ state, owner, player, sourceId, enemy }) => {
  const slot = player.board.findIndex(unit => unit?.instanceId === sourceId)
  const unit = unitAtSlot(state.players[opponent(owner)].board, slot)

  return unit && enemy.includes(unit) ? [unit.instanceId] : []
}

const weakerEnemyUnits: TargetFinder = ({ state, sourceId, enemy, effect }) => {
  const source = boardUnit(state, sourceId)

  if (!source || source.health <= 0 || !enemy.length) return []

  const { attacks, bonuses } = calculateBoardAuras(state)
  const comparison = effect?.comparison ?? DEFAULT_UNIT_STAT_COMPARISON
  const statValue = (unit: BattleUnit, stat: UnitStat) =>
    stat === UNIT_STAT.ATTACK ? attacks.get(unit)! : bonuses.get(unit)!.currentHealth
  const threshold = statValue(source, comparison.source)

  if (bonuses.get(source)!.currentHealth <= 0) return []

  return ids(enemy.filter(unit => {
    const health = bonuses.get(unit)!.currentHealth

    return health > 0 && statValue(unit, comparison.target) < threshold
  }))
}

const pileTargets: TargetFinder = ({ state, player, selector, effect }) => {
  const pile = selector === EFFECT_TARGET.EXILED_CARD ? player.exile : player.graveyard

  return pile.filter(entry => {
    const card = battleCards(state).get(entry.cardId)!

    return (selector !== EFFECT_TARGET.GRAVEYARD_UNIT || card.type === CARD_TYPES.UNIT) && matchesCard(card, effect?.filter)
  }).map(entry => entry.instanceId)
}

const TARGET_FINDERS: Record<TargetKey, TargetFinder> = {
  [EFFECT_TARGET.RANDOM_HAND_CARD]: handCards,
  [EFFECT_TARGET.RANDOM_HAND_UNIT]: handUnits,
  [EFFECT_TARGET.CHOSEN_HAND_CARD]: handCards,
  [EFFECT_TARGET.HAND_UNITS]: handUnits,
  [EFFECT_TARGET.DECK_UNITS]: ({ state, player, effect }) => unitCardIds(state, player.deck, effect?.filter),
  [EFFECT_TARGET.RANDOM_FRIENDLY_UNIT]: friendlyUnits,
  [EFFECT_TARGET.RANDOM_UNIT]: ({ friendly, enemy }) => ids([...friendly, ...enemy]),
  [EFFECT_TARGET.RANDOM_HERO]: () => [EFFECT_TARGET.FRIENDLY_HERO, HERO_TARGET],
  [EFFECT_TARGET.SELF]: self,
  [EFFECT_TARGET.SELF_CARD]: self,
  [EFFECT_TARGET.EQUIPPED_HOST]: ({ context }) => context?.hostId === undefined ? [] : [context.hostId],
  [EFFECT_TARGET.CHOSEN_ANY_ENEMY_UNIT]: ({ enemies, eligible }) => ids(eligible(enemies)),
  [EFFECT_TARGET.ENEMIES_FACING_ALLIES]({ player, state, owner, enemy, effect }) {
    const opposing = state.players[opponent(owner)].board
    const targets = player.board.flatMap((ally, slot) => {
      const unit = unitAtSlot(opposing, slot)

      return ally && matchesUnit(state, ally, effect?.originFilter) && unit && enemy.includes(unit) ? [unit.instanceId] : []
    })

    return [...new Set(targets)]
  },
  [EFFECT_TARGET.ENEMY_FACING_ATTACKER]: ({ context, enemy }) => ids(enemy.filter(unit => unit.instanceId === context?.facingId)),
  [EFFECT_TARGET.EVENT_SOURCE_UNIT]({ state, context }) {
    const unit = boardUnit(state, context?.eventSourceId)

    return unit ? [unit.instanceId] : []
  },
  [EFFECT_TARGET.BRANCH_TARGET]: ({ context }) => context?.branchTarget === undefined ? [] : [context.branchTarget],
  [EFFECT_TARGET.FRIENDLY_HERO]: () => [EFFECT_TARGET.FRIENDLY_HERO],
  [EFFECT_TARGET.ENEMY_HERO]: () => [HERO_TARGET],
  [EFFECT_TARGET.FRIENDLY_UNITS]: friendlyUnits,
  [EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT]: friendlyUnits,
  [EFFECT_TARGET.OTHER_FRIENDLY_UNIT]: otherFriendlyUnits,
  [EFFECT_TARGET.OTHER_FRIENDLY_UNITS]: otherFriendlyUnits,
  [EFFECT_TARGET.ADJACENT_ALLIES]: adjacentFriendlyUnits,
  [EFFECT_TARGET.ALLIES_IN_FORMATION]: ({ state, owner, friendly }) => ids(friendly.filter(unit => inFormation(state, owner, unit))),
  [EFFECT_TARGET.LEFT_FRIENDLY_UNIT]: adjacentFriendlyUnits,
  [EFFECT_TARGET.RIGHT_FRIENDLY_UNIT]: adjacentFriendlyUnits,
  [EFFECT_TARGET.FACING_ENEMY_UNIT]: facingEnemyUnit,
  [EFFECT_TARGET.ENEMY_UNITS]: enemyUnits,
  [EFFECT_TARGET.CHOSEN_ENEMY_UNIT]: enemyUnits,
  [EFFECT_TARGET.CHOSEN_WEAKER_ENEMY_UNIT]: weakerEnemyUnits,
  [EFFECT_TARGET.WEAKER_ENEMY_UNITS]: weakerEnemyUnits,
  [EFFECT_TARGET.RANDOM_ENEMY_UNIT]: enemyUnits,
  [EFFECT_TARGET.RANDOM_ENEMY]: enemyCharacters,
  [EFFECT_TARGET.CHOSEN_ENEMY]: enemyCharacters,
  [EFFECT_TARGET.ENEMY_OR_DAMAGED_HERO]: ({ player, enemy }) =>
    player.health < player.maxHealth ? [...ids(enemy), EFFECT_TARGET.FRIENDLY_HERO] : ids(enemy),
  [EFFECT_TARGET.CHOSEN_DAMAGED_FRIENDLY_UNIT]: woundedAllies,
  [EFFECT_TARGET.DAMAGED_FRIENDLY_UNITS]: woundedAllies,
  [EFFECT_TARGET.RECOVERABLE_FRIENDLY]: ({ friendly }) =>
    ids(friendly.filter(unit => wounded(unit) || Object.keys(unit.statuses ?? {}).some(key => key !== STATUS.TECHNOLOGY))),
  [EFFECT_TARGET.POISONED_FRIENDLY]: ({ friendly }) => ids(friendly.filter(unit => unit.statuses?.[STATUS.POISON])),
  [EFFECT_TARGET.POISONED_ENEMY]: ({ enemy }) => ids(enemy.filter(unit => unit.statuses?.[STATUS.POISON])),
  [EFFECT_TARGET.CONNECTED_ENEMY]: ({ enemy }) => ids(enemy.filter(unit => unit.links?.length)),
  [EFFECT_TARGET.OTHER_UNIT]: ({ friendly, enemy, sourceId }) => ids([...friendly, ...enemy].filter(unit => unit.instanceId !== sourceId)),
  [EFFECT_TARGET.CONNECTED_ALLIES]({ state, sourceId, friendly }) {
    const source = boardUnit(state, sourceId)

    return ids(friendly.filter(unit => source?.links?.includes(unit.instanceId)))
  },
  [EFFECT_TARGET.ENEMY_EQUIPMENT]: ({ eligible, enemies }) => eligible(enemies).flatMap(unit => unit.equipment?.map(card => card.instanceId) ?? []),
  [EFFECT_TARGET.FRIENDLY_EQUIPMENT]: ({ friendly }) => friendly.flatMap(unit => unit.equipment?.map(card => card.instanceId) ?? []),
  [EFFECT_TARGET.GRAVEYARD_CARD]: pileTargets,
  [EFFECT_TARGET.GRAVEYARD_UNIT]: pileTargets,
  [EFFECT_TARGET.RANDOM_GRAVEYARD_CARD]: pileTargets,
  [EFFECT_TARGET.EXILED_CARD]: pileTargets,
  [EFFECT_TARGET.FRIENDLY_EMPTY_SLOT]: () => [],
}

export function targetCandidates(
  state: BattleState, owner: PlayerIndex, sourceId: number, selector?: string,
  effect?: Pick<CardEffect, 'filter' | 'comparison' | 'originFilter'>, context?: TriggerContext,
): (number | string)[] {
  if (!selector) return []
  if (!Object.hasOwn(TARGET_FINDERS, selector)) throw new Error(`Unknown target selector '${selector}'`)

  const query = targetQuery(state, owner, sourceId, selector, effect, context)

  return TARGET_FINDERS[selector as TargetKey](query)
}

function selectedIds(context: EffectContext, secondary: boolean) {
  const { state, owner, source, effect, path, choices } = context
  const selector = secondary ? effect.secondaryTarget : effect.target
  const planned = secondary ? context.secondaryIds : context.targetIds

  if (planned) return planned
  if (!secondary && effect.selection) return selectedTargets(path, choices)
  if (selector && isChosenTarget(selector)) {
    const key = secondary ? effect.secondaryTargetKey ?? path + CHOICE_SUFFIX.SECONDARY : effectTargetKey(effect, path)

    return choices[key] === undefined ? [] : [choices[key]]
  }

  const candidates = targetCandidates(state, owner, source.instanceId, selector, effect, context.context)

  if (selector?.startsWith(TARGET_PREFIX.RANDOM) && candidates.length) return [candidates[randomIndex(state, candidates.length)]]

  return candidates
}

export function resolveEffectTargets(context: EffectContext) {
  return { ...context, targetIds: selectedIds(context, false), secondaryIds: selectedIds(context, true) }
}

export function resolvedIds(context: EffectContext, secondary = false) {
  const ids = selectedIds(context, secondary)
  const selector = secondary ? context.effect.secondaryTarget : context.effect.target

  if (!isChosenUnitTarget(selector)) return ids

  return ids.filter(id => {
    const unit = boardUnit(context.state, id)

    return !unit || canChooseUnit(unit)
  })
}

export function unitTargets(context: EffectContext, secondary = false) {
  return resolvedIds(context, secondary).flatMap(id => {
    const unit = boardUnit(context.state, id)

    return unit ? [unit] : []
  })
}
