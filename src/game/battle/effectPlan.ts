import { BATTLE_RULES } from '../../constants/battle.ts'
import { MECHANICS } from '../../constants/battleMechanics.ts'
import { EFFECT, ROOT_EFFECT_PATH, TRIGGER } from '../../constants/effects.ts'
import { cards, cardsById } from '../../data/cards/index.ts'
import type { CardDefinition, CardEffect } from '../cards/definition.ts'
import { conditionsMet, matchesCard } from './conditions.ts'
import { summonCapacity } from './board.ts'
import { getEffectHandler } from './effects/registry.ts'
import { boardUnit, effectTargetKey, isChosenTarget, targetCandidates } from './effects/targets.ts'
import { randomIndex } from './random.ts'
import type { BattleState, EffectSelections, PlayerIndex, TriggerContext } from './types.ts'

export function supportsCard(card: CardDefinition): boolean {
  function supported(effect: CardEffect): boolean {
    return !!getEffectHandler(effect.type)
      && (effect.options ?? []).every(option => option.effects.every(supported))
      && (effect.branches ?? []).every(branch => branch.effects.every(supported))
  }

  return card.effects.every(supported)
}

export function discoveryOffers(state: BattleState, effect: CardEffect) {
  const pool = cards.filter(card => card.collectible !== false && (!effect.cardIds || effect.cardIds.includes(card.id))
    && matchesCard(card, effect.filter)).sort((a, b) => (a.discoveryOrder ?? Infinity) - (b.discoveryOrder ?? Infinity))
  const offers: string[] = []

  while (pool.length && offers.length < (effect.offerCount ?? MECHANICS.discoverCount)) {
    offers.push(pool.splice(randomIndex(state, pool.length), 1)[0].id)
  }

  return offers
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
): EffectSelections[] {
  let plans = [initial]

  for (const [index, effect] of effects.entries()) {
    if (effect.trigger !== trigger || !conditionsMet(state, owner, effect.conditions)) continue

    const path = `${prefix}/${index}`
    const handler = getEffectHandler(effect.type)

    if (!handler) throw new Error(`Missing handler for ${effect.type}`)
    if (handler.canPlay && !handler.canPlay(state, owner, effect)) return []
    if (effect.type === EFFECT.CHOOSE_ONE) {
      plans = plans.flatMap(plan => effect.options!.filter(option => conditionsMet(state, owner, option.conditions))
        .flatMap(option => effectSelections(state, owner, sourceId, option.effects, undefined, context, false,
          { ...plan, [effect.choiceId!]: option.id }, path + '/' + option.id)))
      continue
    }
    if (effect.type === EFFECT.DISCOVER_CARD) {
      const preview = { ...state }
      const offers = discoveryOffers(preview, effect)

      plans = alternatives(plans, path, offers)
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
      const key = secondary ? effect.secondaryTargetKey ?? path + '/secondary' : primaryKey
      let values = targetCandidates(state, owner, sourceId, selector, effect, context)

      if (effect.type === EFFECT.MOVE_CARD && effect.to === 'board') {
        const capacity = summonCapacity(state.players[owner])
        const reserved = unitPlay && trigger === TRIGGER.PLAY && !boardUnit(state, sourceId) ? 1 : 0

        values = values.filter(id => {
          const entry = [...state.players[owner].graveyard, ...state.players[owner].exile].find(card => card.instanceId === id)
          const card = entry && cardsById.get(entry.cardId)

          return capacity > reserved && card?.type === 'unit' && conditionsMet(state, owner, card.admissionConditions)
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

            return links.length < BATTLE_RULES.linkLimit && other.length < BATTLE_RULES.linkLimit && !links.includes(Number(id))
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

export function playSelections(state: BattleState, owner: PlayerIndex, card: CardDefinition, sourceId: number) {
  if (!conditionsMet(state, owner, card.conditions) || !conditionsMet(state, owner, card.admissionConditions)) return []

  let plans: EffectSelections[] = [{}]

  if (card.equip) {
    const hosts = targetCandidates(state, owner, sourceId, card.equip.target, { type: 'equip', filter: card.equip.filter })

    plans = alternatives(plans, card.equip.targetKey ?? 'host', hosts)
  }

  return plans.flatMap(plan => effectSelections(state, owner, sourceId, card.effects, TRIGGER.PLAY,
    undefined, card.type === 'unit', plan))
}
