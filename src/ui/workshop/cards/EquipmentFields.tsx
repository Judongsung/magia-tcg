import { WORKSHOP_TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { SelectField } from '../effects/SettingPanel.tsx'
import { keywordNames } from '../effects/settingFields.ts'

const ANY_TAG = ''
const EQUIPMENT_STATS = ['attack', 'health'] as const

type Equipment = NonNullable<CardDefinition['equip']>

export function EquipmentFields({ equip, preventLethalOnce, text, onChange }: {
  equip: Equipment; preventLethalOnce?: boolean; text: GameText
  onChange: (changes: Partial<Pick<CardDefinition, 'equip' | 'preventLethalOnce'>>) => void
}) {
  const labels = text.workshopEffects

  return <fieldset className="card-workshop__wide workshop-conditions">
    <legend>{labels.equipmentEffects}</legend>
    <div className="workshop-setting__inputs">
      <SelectField label={labels.params.filterTag} value={equip.filter?.tag ?? ANY_TAG}
        options={[ANY_TAG, ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), [ANY_TAG]: labels.any }}
        onChange={tag => {
          const filter = { ...equip.filter }

          if (tag) filter.tag = tag
          else delete filter.tag
          onChange({ equip: { ...equip, filter: Object.keys(filter).length ? filter : undefined } })
        }} />
      {EQUIPMENT_STATS.map(stat => <label key={stat}>{labels.fields[stat]}
        <input type="number" value={equip[stat] ?? 0}
          onChange={event => {
            const bonus = Math.trunc(event.currentTarget.valueAsNumber) || 0

            if (Number.isSafeInteger(bonus)) onChange({ equip: { ...equip, [stat]: bonus } })
          }} />
      </label>)}
    </div>
    <label className="workshop-effects__optional">
      <input type="checkbox" checked={preventLethalOnce === true}
        onChange={event => onChange({ preventLethalOnce: event.currentTarget.checked || undefined })} />
      {labels.equipmentPreventLethal}
    </label>
  </fieldset>
}
