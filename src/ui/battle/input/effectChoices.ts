import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import { STOP_SELECTION } from '../../../constants/cards/effects.ts'
import { describedBattleChoices, type BattleActionGroup } from '../../../game/battle/actions.ts'
import { historySubject } from '../../../game/battle/history.ts'
import type { BattleAction, BattleState, EffectSelections } from '../../../game/battle/types.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'

export interface EffectOption {
  key: string
  value: string | number
  direct: boolean
  cardId?: string
  fuelId?: string
}

export function optionPrompt(option: EffectOption | undefined, ability?: AbilityText) {
  const effect = option && ability?.effects?.[option.key]

  return effect?.text ? { text: effect.text, textParts: effect.textParts } : undefined
}

export function optionLabel(option: EffectOption, text: GameText, ability?: AbilityText) {
  const { key, value, cardId } = option
  const fuel = option.fuelId

  if (typeof value === 'number' && fuel) {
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

  const decision = describedBattleChoices(group, action, picked)
  const options: EffectOption[] = decision.options.map(([key, value, display]) => {
    const kind = display?.kind
    const cardId = kind === CHOICE_KIND.CARD
      ? display?.cardId ?? (typeof value === 'string' ? value : historySubject(state, state.active, value)?.id) : undefined

    return { key, value, direct: kind === CHOICE_KIND.TARGET, cardId, fuelId: kind === CHOICE_KIND.COUNT ? display?.cardId : undefined }
  })

  return { options, complete: decision.complete }
}
