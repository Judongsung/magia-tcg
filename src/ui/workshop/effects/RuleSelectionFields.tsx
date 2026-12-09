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

export function RuleZoneFields({ zones, availableZones, text, ordered, onChange }: {
  zones: readonly string[]; availableZones: readonly string[]; text: GameText; ordered: boolean; onChange: (zones: string[]) => void
}) {
  const labels = text.workshopEffects
  const options = [...new Set([...availableZones, ...zones])]

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{labels.params.fromZones}</legend>
    <div className="workshop-setting__zone-options">
      {options.map(zone => {
        const selected = zones.includes(zone)

        return <label className="workshop-effects__optional" key={zone}>
          <input type="checkbox" checked={selected} disabled={selected && zones.length === 1}
            onChange={event => onChange(event.currentTarget.checked ? [...zones, zone] : zones.filter(item => item !== zone))} />
          {labels.zones[zone] ?? zone}
        </label>
      })}
    </div>
    {ordered && zones.length > 1 && <output>{labels.searchZoneOrder} {zones.map(zone => labels.zones[zone] ?? zone).join(' → ')}</output>}
  </fieldset>
}
