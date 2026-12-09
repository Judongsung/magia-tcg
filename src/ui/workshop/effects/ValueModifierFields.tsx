import { BATTLE_VALUE, MODIFIER_SIDE } from '../../../constants/battle/values.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { WORKSHOP_TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import { isUnitStatValue, newValueModifier, type ValueModifier } from '../../../game/cards/valueModifier.ts'
import type { GameText } from '../../../locales/types.ts'
import { keywordNames } from './settingFields.ts'
import { SelectField } from './SettingPanel.tsx'

export function ValueModifierFields({ modifier, text, onChange }: {
  modifier: ValueModifier; text: GameText; onChange: (modifier: ValueModifier) => void
}) {
  const labels = text.workshopEffects
  const { value, side, amount } = modifier

  return <>
    <label>{labels.effect}<select value={modifier.value} onChange={event => {
      const value = Object.values(BATTLE_VALUE).find(id => id === event.currentTarget.value)

      if (value) onChange(newValueModifier(value, modifier.side, modifier.amount))
    }}>
      {Object.values(BATTLE_VALUE).map(value => <option key={value} value={value}>{labels.values[value]}</option>)}
    </select></label>
    {modifier.value === BATTLE_VALUE.STATUS_STACKS && <label>{labels.status}<select value={modifier.status} onChange={event => {
      const status = event.currentTarget.value === STATUS.POISON ? STATUS.POISON : STATUS.TECHNOLOGY

      onChange({ ...modifier, status })
    }}>
      {[STATUS.POISON, STATUS.TECHNOLOGY].map(id => <option key={id} value={id}>{text.keywords[id]?.name ?? id}</option>)}
    </select></label>}
    {isUnitStatValue(value) && <SelectField label={labels.params.filterTag}
      value={modifier.tag ?? ''} options={['', ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), '': labels.any }}
      onChange={tag => onChange({ value, side, amount, tag: tag || undefined, includeImmune: modifier.includeImmune })} />}
    {isUnitStatValue(value) && <label className="workshop-effects__optional">
      <input type="checkbox" checked={modifier.includeImmune ?? false}
        onChange={event => onChange({ ...modifier, includeImmune: event.currentTarget.checked || undefined })} />
      {labels.params.includeImmune}</label>}
    <label>{labels.side}<select value={modifier.side} onChange={event => {
      const side = Object.values(MODIFIER_SIDE).find(id => id === event.currentTarget.value)

      if (side) onChange({ ...modifier, side })
    }}>
      {Object.values(MODIFIER_SIDE).map(id => <option key={id} value={id}>{labels.sides[id]}</option>)}
    </select></label>
    <label>{labels.amount}<input type="number" value={modifier.amount || ''} onChange={event => {
      onChange({ ...modifier, amount: Math.trunc(event.currentTarget.valueAsNumber) || 0 })
    }} /></label>
  </>
}
