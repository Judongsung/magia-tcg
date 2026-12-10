import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { REPEAT_MODE } from '../../../constants/cards/effects.ts'
import { DEFAULT_REPEAT_COUNT } from '../../../constants/workshop.ts'
import { newCondition } from '../../../data/workshop/effects/effectDraft.ts'
import type { CardEffect } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { ConditionFields } from './ConditionFields.tsx'
import { RuleFilterFields } from './RuleFilterFields.tsx'
import { SelectField } from './SettingPanel.tsx'

export function RepeatFields({ rule, text, onChange }: {
  rule: CardEffect; text: GameText; onChange: (changes: Partial<CardEffect>) => void
}) {
  const labels = text.workshopEffects.params
  const condition = rule.repeatWhile
  const limit = BATTLE_RULES.REPEAT_LIMIT

  return <>
    <SelectField label={labels.repeatMode} value={condition?.type ?? REPEAT_MODE.COUNT}
      options={Object.values(REPEAT_MODE)} names={text.workshopEffects.repeatModes} onChange={mode => {
        if (mode === REPEAT_MODE.COUNT) onChange({ repeatWhile: undefined, amount: DEFAULT_REPEAT_COUNT })
        else if (mode === REPEAT_MODE.CONDITIONS) onChange({ amount: undefined, repeatWhile: { type: mode, conditions: [newCondition()] } })
        else onChange({ amount: undefined, repeatWhile: { type: REPEAT_MODE.DRAWN_CARD, filter: {} } })
      }} />
    <label>{condition ? labels.repeatLimit : labels.repeatCount}
      <input type="number" min={1} max={limit} value={rule.amount ?? ''} placeholder={String(limit)}
        onChange={event => onChange({ amount: condition && !event.currentTarget.value ? undefined
          : Math.min(limit, Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1)) })} />
    </label>
    {condition?.type === REPEAT_MODE.CONDITIONS && <ConditionFields label={labels.repeatConditions}
      text={text} conditions={condition.conditions} onChange={conditions => onChange({ repeatWhile: { ...condition, conditions } })} />}
    {condition?.type === REPEAT_MODE.DRAWN_CARD && <RuleFilterFields rule={{ ...rule, filter: condition.filter }} text={text}
      onChange={({ filter }) => onChange({ repeatWhile: { ...condition, filter: filter ?? {} } })} />}
  </>
}
