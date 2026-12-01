import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_ACTION, HERO_TARGET, BATTLE_FIELD } from '../../../constants/battle/rules.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import type { BattleAction, BattleState, EffectSelections } from '../../../game/battle/types.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { heroes } from '../../../data/heroes/index.ts'
import { EFFECT, STOP_SELECTION, EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { nextBattleChoices, type BattleActionGroup } from '../../../game/battle/actions.ts'
import { offeredCardId } from '../../../game/battle/resolution/effectPlan.ts'
import type { CardEffect } from '../../../game/cards/definition.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'

export interface EffectOption {
  key: string
  value: string | number
  direct: boolean
  cardId?: string
}

function createdCardChoice(effects: CardEffect[] | undefined, key: string, value: string) {
  const choice = effects?.find(effect => effect.type === EFFECT.CHOOSE_ONE && effect.choiceId === key)
  const branch = choice?.options?.find(option => option.id === value)

  return branch && offeredCardId(branch)
}

function choiceEffects(state: BattleState, action: BattleAction | undefined) {
  const step = state.pendingChoice?.step

  if (step?.kind === RESOLUTION_STEP.EFFECT) return [step.effect]
  if (step?.kind === RESOLUTION_STEP.TRIGGER) return step.effects ?? cardsById.get(step.source.cardId)?.effects

  const player = state.players[state.active]

  if (action?.type === BATTLE_ACTION.POWER) return heroes.find(hero => hero.id === player.heroId)?.power.effects
  if (!action || !(BATTLE_FIELD.INSTANCE_ID in action)) return

  const source = player.hand.find(entry => entry.instanceId === action.instanceId)

  return source && cardsById.get(source.cardId)?.effects
}

export function optionLabel(option: EffectOption, text: GameText, ability?: AbilityText) {
  const { key, value, cardId } = option
  const fuel = key.split('/').at(-1)!

  if (typeof value === 'number' && text.cards[fuel]) {
    return { text: battleMessage(text, BATTLE_MESSAGE_KEY.FUEL_ITEM, { name: text.cards[fuel].name, count: value }) }
  }
  if (cardId) return { text: text.cards[cardId].name }
  if (value === STOP_SELECTION) return { text: text.freeBattle.done }

  const effect = ability?.effects?.[key] ?? Object.values(ability?.effects ?? {}).find(entry => entry.options?.[value])
  const label = effect?.options?.[value]

  return {
    text: label?.name ?? text.cards[value]?.name ?? String(value),
    textParts: label?.nameParts,
    description: label?.text ? { text: label.text, textParts: label.textParts } : undefined,
  }
}

export function nextEffectChoices(group: BattleActionGroup | undefined, action: BattleAction | undefined,
  picked: EffectSelections, state: BattleState) {
  if (!group || !action) return { options: [] }

  const effects = choiceEffects(state, action)
  const decision = nextBattleChoices(group, action, picked)
  const options: EffectOption[] = decision.options.map(([key, value]) => {
    const isCount = cardsById.has(key.split('/').at(-1)!)
    const isHero = value === HERO_TARGET || value === EFFECT_TARGET.FRIENDLY_HERO
    const direct = isHero || (!isCount && state.players.some(player =>
      player.board.some(unit => unit?.instanceId === value) || player.hand.some(card => card.instanceId === value)))
    let cardId: string | undefined

    if (typeof value === 'string') cardId = cardsById.has(value) ? value : createdCardChoice(effects, key, value)
    if (typeof value === 'number' && !direct && !isCount) {
      const cards = state.players.flatMap(player => [...player.exile, ...player.graveyard, ...player.board.flatMap(unit => unit?.equipment ?? [])])

      cardId = cards.find(entry => entry.instanceId === value)?.cardId
    }

    return { key, value, direct, cardId }
  })

  return { options, complete: decision.complete }
}
