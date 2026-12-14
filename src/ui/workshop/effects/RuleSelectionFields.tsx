import type { GameText } from '../../../locales/types.ts'
import { WorkshopChips } from '../shared/WorkshopChips.tsx'

const ADD_CARD_VALUE = ''
const CARD_NAME_PLACEHOLDER = '{card}'

export function RuleCardList({ label, ids, availableIds, cardName, text, onChange, required = false }: {
  label: string; ids: readonly string[]; availableIds: readonly string[]; cardName: (id: string) => string
  text: GameText; onChange: (ids: string[]) => void; required?: boolean
}) {
  const labels = text.workshopEffects
  const available = availableIds.filter(id => !ids.includes(id))
  const chips = ids.map(id => {
    const name = cardName(id)

    return { id, name, removeLabel: labels.removeRuleCard.replace(CARD_NAME_PLACEHOLDER, () => name) }
  })

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{label}</legend>
    <select value={ADD_CARD_VALUE} aria-label={labels.addRuleCard} disabled={!available.length}
      onChange={event => onChange([...ids, event.currentTarget.value])}>
      <option value={ADD_CARD_VALUE} disabled>{labels.addRuleCard}</option>
      {available.map(id => <option key={id} value={id}>{cardName(id)}</option>)}
    </select>
    {!required && !ids.length && <span>{labels.any}</span>}
    <WorkshopChips label={label} chips={chips} removeDisabled={required && ids.length === 1}
      onRemove={index => onChange(ids.filter((_, position) => position !== index))} />
  </fieldset>
}

export function RuleChecklist({ label, values, available, name, orderLabel, onChange }: {
  label: string; values: readonly string[]; available: readonly string[]; name: (value: string) => string
  orderLabel?: string; onChange: (values: string[]) => void
}) {
  const options = [...new Set([...available, ...values])]

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{label}</legend>
    <div className="workshop-setting__zone-options">
      {options.map(value => {
        const selected = values.includes(value)

        return <label className="workshop-effects__optional" key={value}>
          <input type="checkbox" checked={selected} disabled={selected && values.length === 1}
            onChange={event => onChange(event.currentTarget.checked ? [...values, value] : values.filter(item => item !== value))} />
          {name(value)}
        </label>
      })}
    </div>
    {orderLabel && values.length > 1 && <output>{orderLabel} {values.map(name).join(' → ')}</output>}
  </fieldset>
}
