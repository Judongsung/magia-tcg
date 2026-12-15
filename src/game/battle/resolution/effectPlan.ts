import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import { boardUnit, designatedSlot, summonTargetGroups } from '../board/positions.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { EFFECT, EFFECT_TARGET, ROOT_EFFECT_PATH, TRIGGER, CARD_ZONE, EQUIPMENT_HOST_KEY, CHOICE_SUFFIX } from '../../../constants/cards/effects.ts'
import { isChosenTarget } from '../../cards/effectSpecs.ts'
import { battleCards } from '../cards/cardCatalog.ts'
import type { CardDefinition, CardEffect, CardEffectOption } from '../../cards/definition.ts'
import { conditionsMet } from './conditions.ts'
import type { PreparedPlayEffect } from './unitPlay.ts'
import { summonCapacity, unitPlacementSlots, usesWholeBoard } from '../board/board.ts'
import { getEffectHandler } from '../effects/registry.ts'
import { effectTargetKey, targetCandidates } from '../effects/targets.ts'
import { effectOwner } from '../players.ts'
import { multipleTargetPlan } from './multipleTargets.ts'
import type { BattleState, EffectSelections, PlayerIndex, TriggerContext } from '../types.ts'
import { COMPLETE_CHOICE, joinChoices, normalizeSelections, omitChoices, type ChoiceDisplay, type ChoicePlan } from './choicePlan.ts'

export function supportsCard(card: CardDefinition): boolean {
  function supported(effect: CardEffect): boolean {
    return !!getEffectHandler(effect.type)
      && (effect.effects ?? []).every(supported)
      && (effect.options ?? []).every(option => option.effects.every(supported))
      && (effect.branches ?? []).every(branch => branch.effects.every(supported))
  }

  return card.effects.every(supported)
}

const CARD_TARGETS = new Set<string>([EFFECT_TARGET.GRAVEYARD_CARD, EFFECT_TARGET.GRAVEYARD_UNIT, EFFECT_TARGET.EXILED_CARD,
  EFFECT_TARGET.FRIENDLY_EQUIPMENT, EFFECT_TARGET.ENEMY_EQUIPMENT])

export function offeredCardId(option: CardEffectOption) {
  const reward = option.effects[0]

  if (option.effects.length === 1 && reward.zone === CARD_ZONE.HAND
    && (reward.type === EFFECT.CREATE_CARD || reward.type === EFFECT.CREATE_ADJUSTED_CARD)) return reward.cardId
}

type ChoiceValue = EffectSelections[string]
type BuildPlan = (picked: EffectSelections) => ChoicePlan

type SelectionStage = {
  reads: ReadonlySet<string>
  build: BuildPlan
}

type PlanQuery = {
  state: BattleState
  owner: PlayerIndex
  sourceId: number
  context?: TriggerContext
  deferred: Set<string>
  overwritesChoice?: boolean
}

const COMPLETE_STAGE: SelectionStage = { reads: new Set(), build: () => COMPLETE_CHOICE }
const BLOCKED_STAGE: SelectionStage = { reads: new Set(), build: () => null }

function selectionStage(reads: Iterable<string>, build: BuildPlan): SelectionStage {
  const keys = new Set(reads)
  const cache = new Map<string, ChoicePlan>()

  return {
    reads: keys,
    build(picked) {
      // Only choices used by the rest of the effect can change its continuation.
      const key = JSON.stringify([...keys].map(id => Object.hasOwn(picked, id) ? picked[id] : null))

      if (!cache.has(key)) cache.set(key, build(picked))

      return cache.get(key)!
    },
  }
}

function selectValue(key: string, values: ChoiceValue[], picked: EffectSelections, next: SelectionStage, display: ChoiceDisplay): ChoicePlan {
  if (Object.hasOwn(picked, key)) return values.includes(picked[key]) ? next.build(picked) : null

  return joinChoices(values.map(value => ({ choice: [key, value, display], next: next.build({ ...picked, [key]: value }) })))
}

function boardMoveTargets(query: Pick<PlanQuery, 'state' | 'owner'>, values: ChoiceValue[], reserveSlot: boolean) {
  const { state, owner } = query
  const player = state.players[owner]
  const capacity = summonCapacity(state, player)

  if (capacity <= Number(reserveSlot)) return []

  const ids = new Set(values)
  const catalog = battleCards(state)

  return [...player.graveyard, ...player.exile, ...player.hand].filter(entry => {
    if (!ids.has(entry.instanceId)) return false
    const card = catalog.get(entry.cardId)

    if (card?.type !== CARD_TYPES.UNIT || !conditionsMet(state, owner, card.admissionConditions)) return false
    if (reserveSlot && usesWholeBoard(card)) return false

    const fixed = designatedSlot(state, owner, card.id)
    const slots = unitPlacementSlots(state, player, card)

    return fixed === undefined ? slots.length > 0 : slots.includes(fixed)
  })
}

function distinctTargets(state: BattleState, values: ChoiceValue[], primary: ChoiceValue, link: boolean) {
  return values.filter(id => {
    if (id === primary) return false
    if (!link) return true

    const links = boardUnit(state, primary)?.links ?? []
    const other = boardUnit(state, id)?.links ?? []

    return links.length < BATTLE_RULES.LINK_LIMIT && other.length < BATTLE_RULES.LINK_LIMIT && !links.includes(Number(id))
  })
}

export function hasReadyConditionalPlayEffect(state: BattleState, owner: PlayerIndex, card: CardDefinition, sourceId: number) {
  const unitPlay = card.type === CARD_TYPES.UNIT
  const query = { state, owner, sourceId }

  return card.effects.some(effect => {
    if (effect.trigger !== TRIGGER.PLAY || !effect.conditions?.length || effect.requiresTargetKey) return false
    if (!conditionsMet(state, owner, effect.conditions)) return false

    const handler = getEffectHandler(effect.type)
    if (handler?.canPlay && !handler.canPlay(state, owner, { ...effect, optionalTarget: false })) return false
    if (effect.type === EFFECT.SUMMON || effect.type === EFFECT.SEARCH_CARD && effect.to === CARD_ZONE.BOARD) {
      const boardOwner = effect.type === EFFECT.SUMMON ? effectOwner(owner, effect.side) : owner
      const capacity = summonCapacity(state, state.players[boardOwner])
      const consumesSlot = unitPlay && boardOwner === owner

      if (!effect.replaceIfBoardFull && capacity <= Number(consumesSlot)) return false
      if (consumesSlot && (usesWholeBoard(card) ||
        effect.type === EFFECT.SUMMON && usesWholeBoard(battleCards(state).get(effect.cardId!)!))) return false
    }

    const validTargets = (selector: string) => {
      const ids = targetCandidates(state, owner, sourceId, selector, effect)

      return effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.BOARD && isChosenTarget(selector)
        ? boardMoveTargets(query, ids, unitPlay && !boardUnit(state, sourceId)).map(entry => entry.instanceId) : ids
    }

    const primary = effect.target && effect.target !== EFFECT_TARGET.FRIENDLY_EMPTY_SLOT ? validTargets(effect.target) : undefined
    if (primary && primary.length < (effect.selection?.min ?? 1)) return false
    if (!effect.secondaryTarget || effect.optionalSecondaryTarget && effect.type !== EFFECT.CONNECT) return true

    const secondary = validTargets(effect.secondaryTarget)
    const linked = effect.type === EFFECT.CONNECT
    if (!primary || (!linked && !effect.distinctSecondaryTarget)) return secondary.length > 0

    return primary.some(id => distinctTargets(state, secondary, id, linked).length > 0)
  })
}

function targetStage(query: PlanQuery, effect: CardEffect, path: string, secondary: boolean, unitPlay: boolean,
  trigger: string | undefined, next: SelectionStage): SelectionStage {
  const selector = secondary ? effect.secondaryTarget : effect.target

  if (!selector || !isChosenTarget(selector)) return next

  const { state, owner, sourceId, context } = query
  const discard = selector === EFFECT_TARGET.CHOSEN_HAND_CARD && effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.GRAVEYARD
  const kind = discard ? CHOICE_KIND.DISCARD : CARD_TARGETS.has(selector) ? CHOICE_KIND.CARD : CHOICE_KIND.TARGET
  const primaryKey = effectTargetKey(effect, path)
  const key = secondary ? effect.secondaryTargetKey ?? path + CHOICE_SUFFIX.SECONDARY : primaryKey
  const distinct = secondary && (effect.type === EFFECT.CONNECT || effect.distinctSecondaryTarget)
  const optional = secondary ? effect.optionalSecondaryTarget : effect.optionalTarget
  const required = effect.requiresTargetKey
  const reads = new Set([...next.reads, key])
  const targets = targetCandidates(state, owner, sourceId, selector, effect, context)
  const movingToBoard = effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.BOARD
  const reserveSlot = movingToBoard && unitPlay && trigger === TRIGGER.PLAY && !boardUnit(state, sourceId)
  const summons = movingToBoard ? boardMoveTargets(query, targets, reserveSlot) : undefined
  const values = summons?.map(entry => entry.instanceId) ?? targets

  if (required) reads.add(required)
  if (distinct) reads.add(primaryKey)
  if (CARD_TARGETS.has(selector) && !effect.selection) query.deferred.add(key)

  return selectionStage(reads, picked => {
    if (required && !Object.hasOwn(picked, required)) return next.build(picked)

    const candidates = distinct ? distinctTargets(state, values, picked[primaryKey] ?? sourceId, effect.type === EFFECT.CONNECT) : values

    if (!secondary && effect.selection) {
      const groups = summons ? summonTargetGroups(state, owner, summons)
        : candidates.flatMap(id => typeof id === 'number' ? [[id]] : [])
      const player = state.players[owner]
      let capacity = groups.length

      if (summons && !effect.replaceIfBoardFull) capacity = summonCapacity(state, player) - Number(reserveSlot)
      if (effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.HAND && CARD_TARGETS.has(selector)) {
        const leavesHand = trigger === TRIGGER.PLAY && player.hand.some(entry => entry.instanceId === sourceId)

        capacity = BATTLE_RULES.HAND_LIMIT - player.hand.length + Number(leavesHand)
      }
      const selection = { ...effect.selection, max: Math.min(effect.selection.max ?? groups.length, capacity) }

      if (Math.min(groups.length, selection.max) < selection.min) return optional || unitPlay ? next.build(picked) : null

      return multipleTargetPlan(path, groups, selection, kind, next.build(picked))
    }
    if (!candidates.length && (optional || unitPlay)) return next.build(picked)

    return selectValue(key, candidates, picked, next, { kind })
  })
}

function optionStage(query: PlanQuery, effect: CardEffect, path: string, next: SelectionStage) {
  const key = effect.choiceId!
  const options = effect.options!
  const branches = options.filter(option => conditionsMet(query.state, query.owner, option.conditions)).map(option => ({
    id: option.id, cardId: offeredCardId(option), stage: effectStages(query, option.effects, undefined, false, path + '/' + option.id, next),
  }))
  const reads = new Set(branches.flatMap(({ stage }) => [...stage.reads]))

  reads.add(key)
  if (options.some(offeredCardId)) query.deferred.add(key)

  return selectionStage(reads, picked => {
    if (Object.hasOwn(picked, key)) query.overwritesChoice = true

    return joinChoices(branches.map(({ id, cardId, stage }) => ({ choice: [key, id, cardId ? { kind: CHOICE_KIND.CARD, cardId } : { kind: CHOICE_KIND.OPTION }], next: stage.build({ ...picked, [key]: id }) })))
  })
}

function effectStages(query: PlanQuery, effects: PreparedPlayEffect[], trigger: string | undefined, unitPlay: boolean,
  prefix: string, continuation = COMPLETE_STAGE): SelectionStage {
  const { state, owner } = query

  return effects.reduceRight((next, effect, index) => {
    if (effect.trigger !== trigger || !conditionsMet(state, owner, effect.conditions)) return next

    const path = prefix + '/' + (effect.definitionIndex ?? index)
    const handler = getEffectHandler(effect.type)

    if (!handler) throw new Error('Missing handler for ' + effect.type)
    if (handler.canPlay && !handler.canPlay(state, owner, effect)) return BLOCKED_STAGE
    if (effect.type === EFFECT.CHOOSE_ONE) return optionStage(query, effect, path, next)

    if (effect.type === EFFECT.CONSUME_SELECTED_CARDS) {
      const groups = state.players[owner].hand
        .filter(card => card.instanceId !== query.sourceId && effect.cardIds!.includes(card.cardId))
        .map(card => [card.instanceId])

      return selectionStage(next.reads, picked => multipleTargetPlan(path, groups, { min: 0 }, CHOICE_KIND.TARGET, next.build(picked)))
    }
    const secondary = targetStage(query, effect, path, true, unitPlay, trigger, next)

    return targetStage(query, effect, path, false, unitPlay, trigger, secondary)
  }, continuation)
}

function buildPlan(query: PlanQuery, first: SelectionStage) {
  const plan = first.build({})

  return query.overwritesChoice ? normalizeSelections(plan) : plan
}

export function effectSelections(state: BattleState, owner: PlayerIndex, sourceId: number, effects: CardEffect[], trigger?: string,
  context?: TriggerContext, unitPlay = false, prefix: string = ROOT_EFFECT_PATH) {
  const query = { state, owner, sourceId, context, deferred: new Set<string>() }

  return buildPlan(query, effectStages(query, effects, trigger, unitPlay, prefix))
}

export interface CardPlayPlan {
  plans: ChoicePlan
  commitments: ChoicePlan
  hasDeferredChoices: boolean
}

export function planCardPlay(state: BattleState, owner: PlayerIndex, card: CardDefinition, sourceId: number, automatic = false): CardPlayPlan {
  if (!conditionsMet(state, owner, card.conditions) || !conditionsMet(state, owner, card.admissionConditions)) {
    return { plans: null, commitments: null, hasDeferredChoices: false }
  }

  const query = { state, owner, sourceId, deferred: new Set<string>() }
  const effects = effectStages(query, card.effects, TRIGGER.PLAY, card.type === CARD_TYPES.UNIT, ROOT_EFFECT_PATH)
  let first = effects

  if (card.equip) {
    const key = card.equip.targetKey ?? EQUIPMENT_HOST_KEY
    const hosts = targetCandidates(state, owner, sourceId, card.equip.target, { filter: card.equip.filter })

    first = selectionStage([key, ...effects.reads], picked => selectValue(key, hosts, picked, effects, { kind: CHOICE_KIND.TARGET }))
  }

  const plans = buildPlan(query, first)
  const hasDeferredChoices = !automatic && query.deferred.size > 0

  return { plans, commitments: hasDeferredChoices ? omitChoices(plans, query.deferred) : plans, hasDeferredChoices }
}
