import { EFFECT } from '../constants/cards/effects.ts'
import { BATTLE_MESSAGE_KEY } from '../constants/battle/messages.ts'
import { PROJECT_PROGRESS_METRIC } from '../constants/battle/stats.ts'
import type { CardEffect } from '../game/cards/definition.ts'
import type { CardProgress } from '../game/battle/cards/cardProgress.ts'
import type { PlayerIndex } from '../game/battle/types.ts'
import type { AbilityText, GameText } from './types.ts'

const TARGET_ROLE = {
  PRIMARY: 'primary',
  SECONDARY: 'secondary',
} as const

const PROGRESS_PREFIX = 'progress_'

export function effectText(owner: AbilityText, effect: CardEffect) {
  const key = effect.textKey ?? effect.choiceId

  if (!key) return undefined

  const entry = owner.effects?.[key]

  if (!entry) throw new Error(`Missing effect translation: ${key}`)

  return entry
}

// Used for both selectable options and named random outcomes.
export function optionText(owner: AbilityText, effect: CardEffect, optionId: string) {
  const entry = effectText(owner, effect)?.options?.[optionId]

  if (!entry) throw new Error(`Missing option translation: ${effect.textKey ?? effect.choiceId}/${optionId}`)

  return entry
}

export function battleResultText(locale: GameText, winner: PlayerIndex | null) {
  if (winner === null) return locale.battle.tie

  return winner === 0 ? locale.battle.victory : locale.battle.defeat
}

export function battleMessage(
  locale: GameText, key: string, values: Record<string, string | number> = {},
) {
  const template = locale.battle[key]

  if (typeof template !== 'string') throw new Error(`Missing battle message: ${key}`)

  return template.replace(/\{(\w+)\}/g, (_, parameter: string) => {
    if (!Object.hasOwn(values, parameter)) throw new Error(`Missing parameter ${parameter} for ${key}`)

    return String(values[parameter])
  })
}

export function statLabel(locale: GameText, stat: string) {
  return battleMessage(locale, PROGRESS_PREFIX + stat)
}

export function progressText(locale: GameText, cardId: string, counter: CardProgress) {
  const label = counter.metric === PROJECT_PROGRESS_METRIC ? locale.cards[cardId].project!.name
    : locale.keywords[counter.metric]?.name ?? statLabel(locale, counter.metric)
  const name = counter.cardId ? locale.cards[counter.cardId].name + ' · ' + label : label
  const value = counter.goal === undefined ? counter.value : counter.value + '/' + counter.goal

  return battleMessage(locale, counter.enemy ? BATTLE_MESSAGE_KEY.ENEMY_CONDITION_PROGRESS : BATTLE_MESSAGE_KEY.CONDITION_PROGRESS, { name, value })
}

// Ask for an effect-specific decision separately from any subsequent target selection.
export function decisionPrompt(
  locale: GameText, owner: AbilityText, effect: CardEffect,
  fallback: typeof BATTLE_MESSAGE_KEY.CHOOSE_MODE | typeof BATTLE_MESSAGE_KEY.DISCOVER | typeof BATTLE_MESSAGE_KEY.FUEL,
) {
  return effectText(owner, effect)?.text ?? battleMessage(locale, fallback)
}

export function targetPrompt(locale: GameText, effect: CardEffect, step: (typeof TARGET_ROLE)[keyof typeof TARGET_ROLE] = TARGET_ROLE.PRIMARY) {
  if (step === TARGET_ROLE.SECONDARY) {
    if (effect.type === EFFECT.CONNECT) return battleMessage(locale, BATTLE_MESSAGE_KEY.SECONDARY_CONNECT)
    if (effect.type === EFFECT.EXILE) return battleMessage(locale, BATTLE_MESSAGE_KEY.SECONDARY_EXILE)

    return battleMessage(locale, BATTLE_MESSAGE_KEY.SECONDARY_TARGET)
  }

  const key = effect.target && Object.hasOwn(locale.battle, effect.target) ? effect.target : BATTLE_MESSAGE_KEY.CHOOSE_TARGET

  return battleMessage(locale, key)
}
