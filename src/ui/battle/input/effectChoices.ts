import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import { describedBattleChoices, type BattleActionGroup } from '../../../game/battle/actions.ts'
import { targetSelection } from '../../../game/battle/resolution/multipleTargets.ts'
import { historySubject } from '../../../game/battle/history.ts'
import type { BattleAction, BattleState, EffectSelections } from '../../../game/battle/types.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'

export interface EffectOption {
  key: string
  value: string | number
  direct: boolean
  cardId?: string
  selected?: boolean
  unavailable?: boolean
}

export function multipleTargetPrompt(text: GameText, range: { min: number; max: number }) {
  if (!range.min) return battleMessage(text, BATTLE_MESSAGE_KEY.CHOOSE_UP_TO, { count: range.max })
  if (range.min === range.max) return battleMessage(text, BATTLE_MESSAGE_KEY.CHOOSE_EXACTLY, { count: range.min })

  return battleMessage(text, BATTLE_MESSAGE_KEY.CHOOSE_MULTIPLE, { min: range.min, max: range.max })
}

export function optionPrompt(option: EffectOption | undefined, ability?: AbilityText) {
  const effect = option && ability?.effects?.[option.key]

  return effect?.text ? { text: effect.text, textParts: effect.textParts } : undefined
}

export function optionLabel(option: EffectOption, text: GameText, ability?: AbilityText) {
  const { key, value, cardId } = option
  if (cardId) return { text: text.cards[cardId].name }

  const effect = ability?.effects?.[key] ?? Object.values(ability?.effects ?? {}).find(entry => entry.options?.[value])
  const label = effect?.options?.[value]

  return {
    text: label?.name ?? text.cards[value]?.name ?? String(value),
    textParts: label?.nameParts,
    description: label?.text ? { text: label.text, textParts: label.textParts } : undefined,
  }
}

export function nextEffectChoices(group: BattleActionGroup | undefined, action: BattleAction | undefined,
  picked: EffectSelections, state: BattleState, selected = new Set<number>()) {
  if (!group || !action) return { options: [] }

  const decision = describedBattleChoices(group, action, picked)
  const display = decision.options[0]?.[2]
  const multiple = display?.multiple
  const discard = display?.kind === CHOICE_KIND.DISCARD

  if (multiple) {
    const direct = discard || display.kind === CHOICE_KIND.TARGET
    const batch = targetSelection(multiple, selected)
    const options: EffectOption[] = batch.options.map(option => ({
      ...option, key: multiple.key, direct,
      cardId: direct ? undefined : historySubject(state, state.active, option.value)?.id,
    }))

    return { options, multiple, discard, confirmed: batch.confirmed }
  }

  if (discard) {
    const options: EffectOption[] = decision.options.map(([key, value]) => ({ key, value, direct: true }))
    const chosen = options.find(option => typeof option.value === 'number' && selected.has(option.value))
    const confirmed = chosen && selected.size === 1 ? { [chosen.key]: chosen.value } : undefined

    return { options, discard, confirmed }
  }

  const options: EffectOption[] = decision.options.map(([key, value, display]) => {
    const kind = display?.kind
    const cardId = kind === CHOICE_KIND.CARD
      ? display?.cardId ?? (typeof value === 'string' ? value : historySubject(state, state.active, value)?.id) : undefined

    return { key, value, direct: kind === CHOICE_KIND.TARGET, cardId }
  })

  return { options, complete: decision.complete }
}
