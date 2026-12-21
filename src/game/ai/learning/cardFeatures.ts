import { CARD_ZONE, EFFECT, EFFECT_TARGET, TRIGGER } from '../../../constants/cards/effects.ts'
import type { CardDefinition } from '../../cards/definition.ts'
import { hasEffect } from '../cardEffects.ts'

const HAND_TARGETS = new Set<string>([
  EFFECT_TARGET.CHOSEN_HAND_CARD, EFFECT_TARGET.RANDOM_HAND_CARD, EFFECT_TARGET.RANDOM_HAND_UNIT, EFFECT_TARGET.HAND_UNITS,
])
const GRAVEYARD_TARGETS = new Set<string>([
  EFFECT_TARGET.GRAVEYARD_UNIT, EFFECT_TARGET.GRAVEYARD_CARD, EFFECT_TARGET.RANDOM_GRAVEYARD_CARD,
])

function inspect(card: CardDefinition) {
  const effects = card.effects

  return {
    token: Boolean(card.token),
    discardReward: hasEffect(effects, effect => effect.trigger === TRIGGER.DISCARD),
    discardWhileHeld: hasEffect(effects, effect => effect.trigger === TRIGGER.DISCARD_WHILE_HELD),
    discard: hasEffect(effects, effect => effect.type === EFFECT.DISCARD_FROM_HAND
      || (effect.type === EFFECT.MOVE_CARD && effect.to === CARD_ZONE.GRAVEYARD && HAND_TARGETS.has(effect.target ?? ''))),
    graveyard: hasEffect(effects, effect => GRAVEYARD_TARGETS.has(effect.target ?? '') || Boolean(effect.fromZones?.includes(CARD_ZONE.GRAVEYARD))),
    exile: hasEffect(effects, effect => effect.target === EFFECT_TARGET.EXILED_CARD || Boolean(effect.fromZones?.includes(CARD_ZONE.EXILE))),
    ongoing: Boolean(card.auras?.length || card.valueModifiers?.length || card.costModifiers?.length
      || effects.some(effect => effect.trigger === TRIGGER.TURN_START || effect.trigger === TRIGGER.TURN_END)),
  }
}

// Definitions are shared within a catalog. Workshop decks can reuse an ID with a different definition.
const cache = new WeakMap<CardDefinition, ReturnType<typeof inspect>>()

export function invalidateCardFeatures(card: CardDefinition) {
  cache.delete(card)
}

export function cardFeatures(card: CardDefinition) {
  const existing = cache.get(card)
  if (existing) return existing

  const features = inspect(card)
  cache.set(card, features)

  return features
}
