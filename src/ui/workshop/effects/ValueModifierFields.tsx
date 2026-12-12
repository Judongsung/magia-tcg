import { BATTLE_VALUE, MODIFIER_SIDE } from '../../../constants/battle/values.ts'
import { EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { WORKSHOP_TAGS } from '../../../workshop/effects/effectSpecs.ts'
import { newValueModifier, supportsLinkFilter, supportsTagFilter, type ValueModifier } from '../../../game/cards/valueModifier.ts'
import type { GameText } from '../../../locales/types.ts'
import { keywordNames } from './settingFields.ts'
import { SelectField } from './SettingPanel.tsx'

export function ValueModifierFields({ modifier, text, onChange }: {
  modifier: ValueModifier; text: GameText; onChange: (modifier: ValueModifier) => void
}) {
  const labels = text.workshopEffects
  const { value, side, amount, linkedToSide } = modifier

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
    {supportsTagFilter(value) && <SelectField label={labels.params.filterTag}
      value={modifier.tag ?? ''} options={['', ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), '': labels.any }}
      onChange={tag => onChange({ value, side, amount, linkedToSide, tag: tag || undefined })} />}
    {supportsLinkFilter(value) && <SelectField label={labels.params.linkedToSide}
      value={linkedToSide ?? ''} options={['', ...Object.values(EFFECT_SIDE)]} names={{ ...labels.sides, '': labels.any }}
      onChange={choice => onChange({ ...modifier, linkedToSide: Object.values(EFFECT_SIDE).find(id => id === choice) })} />}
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
