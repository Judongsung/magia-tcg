import { designatedSlot } from '../board/positions.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { EFFECT, EFFECT_TARGET, ROOT_EFFECT_PATH, TRIGGER, CARD_ZONE, EQUIPMENT_HOST_KEY, CHOICE_SUFFIX } from '../../../constants/cards/effects.ts'
import { cardsById } from '../../../data/cards/index.ts'
import type { CardDefinition, CardEffect, CardEffectOption } from '../../cards/definition.ts'
import { conditionsMet } from './conditions.ts'
import { summonCapacity } from '../board/board.ts'
import { getEffectHandler } from '../effects/registry.ts'
import { boardUnit, effectTargetKey, isChosenTarget, targetCandidates } from '../effects/targets.ts'
import type { BattleState, EffectSelections, PlayerIndex, TriggerContext } from '../types.ts'

export function supportsCard(card: CardDefinition): boolean {
  function supported(effect: CardEffect): boolean {
    return !!getEffectHandler(effect.type)
      && (effect.options ?? []).every(option => option.effects.every(supported))
      && (effect.branches ?? []).every(branch => branch.effects.every(supported))
  }

  return card.effects.every(supported)
}

const CARD_TARGETS = new Set<string>([EFFECT_TARGET.GRAVEYARD_UNIT, EFFECT_TARGET.EXILED_CARD,
  EFFECT_TARGET.FRIENDLY_EQUIPMENT, EFFECT_TARGET.ENEMY_EQUIPMENT])

export function offeredCardId(option: CardEffectOption) {
  const reward = option.effects[0]

  if (option.effects.length === 1 && reward.type === EFFECT.CREATE_CARD && reward.zone === CARD_ZONE.HAND) return reward.cardId
}

function alternatives(plans: EffectSelections[], key: string, values: (string | number)[]) {
  return plans.flatMap(plan => {
    if (Object.hasOwn(plan, key)) return values.includes(plan[key]) ? [plan] : []

    return values.map(value => ({ ...plan, [key]: value }))
  })
}

export function effectSelections(
  state: BattleState, owner: PlayerIndex, sourceId: number, effects: CardEffect[], trigger?: string,
  context?: TriggerContext, unitPlay = false, initial: EffectSelections = {}, prefix = ROOT_EFFECT_PATH as string,
  cardChoices?: Set<string>,
): EffectSelections[] {
  let plans = [initial]

  for (const [index, effect] of effects.entries()) {
    if (effect.trigger !== trigger || !conditionsMet(state, owner, effect.conditions)) continue

    const path = `${prefix}/${index}`
    const handler = getEffectHandler(effect.type)

    if (!handler) throw new Error(`Missing handler for ${effect.type}`)
    if (handler.canPlay && !handler.canPlay(state, owner, effect)) return []
    if (effect.type === EFFECT.CHOOSE_ONE) {
      if (cardChoices && effect.options!.some(offeredCardId)) cardChoices.add(effect.choiceId!)
      plans = plans.flatMap(plan => effect.options!.filter(option => conditionsMet(state, owner, option.conditions))
        .flatMap(option => effectSelections(state, owner, sourceId, option.effects, undefined, context, false,
          { ...plan, [effect.choiceId!]: option.id }, path + '/' + option.id, cardChoices)))
      continue
    }
    if (effect.type === EFFECT.CONSUME_HAND_FUEL_FOR_DAMAGE) {
      for (const id of effect.cardIds!) {
        const copies = state.players[owner].hand.filter(entry => entry.cardId === id).length

        plans = alternatives(plans, path + '/' + id, Array.from({ length: copies + 1 }, (_, count) => count))
      }
    }

    for (const secondary of [false, true]) {
      const selector = secondary ? effect.secondaryTarget : effect.target

      if (!selector || !isChosenTarget(selector)) continue

      const primaryKey = effectTargetKey(effect, path)
      const key = secondary ? effect.secondaryTargetKey ?? path + CHOICE_SUFFIX.SECONDARY : primaryKey

      if (CARD_TARGETS.has(selector)) cardChoices?.add(key)

      let values = targetCandidates(state, owner, sourceId, selector, effect, context)

      if (effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.BOARD) {
        const player = state.players[owner]
        const capacity = summonCapacity(player)
        const reserved = unitPlay && trigger === TRIGGER.PLAY && !boardUnit(state, sourceId) ? 1 : 0

        values = values.filter(id => {
          const entry = [...player.graveyard, ...player.exile].find(card => card.instanceId === id)
          const card = entry && cardsById.get(entry.cardId)

          if (capacity <= reserved || card?.type !== CARD_TYPES.UNIT || !conditionsMet(state, owner, card.admissionConditions)) return false

          const fixed = designatedSlot(state, owner, card.id)

          return fixed === undefined || player.board[fixed] === null
        })
      }
      plans = plans.flatMap(plan => {
        if (effect.requiresTargetKey && !Object.hasOwn(plan, effect.requiresTargetKey)) return [plan]

        const primary = plan[primaryKey] ?? sourceId
        const candidates = secondary && (effect.type === EFFECT.CONNECT || effect.distinctSecondaryTarget)
          ? values.filter(id => {
            if (id === primary) return false
            if (effect.type !== EFFECT.CONNECT) return true

            const links = boardUnit(state, primary)?.links ?? []
            const other = boardUnit(state, id)?.links ?? []

            return links.length < BATTLE_RULES.LINK_LIMIT && other.length < BATTLE_RULES.LINK_LIMIT && !links.includes(Number(id))
          })
          : values
        const optional = secondary ? effect.optionalSecondaryTarget : effect.optionalTarget

        if (!candidates.length && (optional || unitPlay)) return [plan]

        return alternatives([plan], key, candidates)
      })
    }
  }

  return plans
}

export function playSelections(state: BattleState, owner: PlayerIndex, card: CardDefinition, sourceId: number, cardChoices?: Set<string>) {
  if (!conditionsMet(state, owner, card.conditions) || !conditionsMet(state, owner, card.admissionConditions)) return []

  let plans: EffectSelections[] = [{}]

  if (card.equip) {
    const hosts = targetCandidates(state, owner, sourceId, card.equip.target, { filter: card.equip.filter })

    plans = alternatives(plans, card.equip.targetKey ?? EQUIPMENT_HOST_KEY, hosts)
  }

  return plans.flatMap(plan => effectSelections(state, owner, sourceId, card.effects, TRIGGER.PLAY,
    undefined, card.type === CARD_TYPES.UNIT, plan, ROOT_EFFECT_PATH, cardChoices))
}

export interface CardPlayPlan {
  plans: EffectSelections[]
  commitments: EffectSelections[]
  hasDeferredChoices?: boolean
}

export function planCardPlay(state: BattleState, owner: PlayerIndex, card: CardDefinition, sourceId: number): CardPlayPlan {
  const cardChoices = new Set<string>()
  const plans = playSelections(state, owner, card, sourceId, cardChoices)

  if (!cardChoices.size) return { plans, commitments: plans }

  const commitments = new Map<string, EffectSelections>()

  for (const plan of plans) {
    const visible = Object.fromEntries(Object.entries(plan).filter(([key]) => !cardChoices.has(key)))
    commitments.set(JSON.stringify(visible), visible)
  }

  return { plans, commitments: [...commitments.values()], hasDeferredChoices: true }
}
