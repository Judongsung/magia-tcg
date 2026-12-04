import { useContext } from 'react'
import { STAT } from '../../constants/battle/stats.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { CONDITION, DEFAULT_CONDITION_MINIMUM } from '../../constants/cards/effects.ts'
import { WORKSHOP_STATUSES } from '../../data/workshop/effects/effectSpecs.ts'
import type { CardCondition, CardFilter } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { WorkshopCardReferences } from '../workshop/effects/cardReferences.ts'
import { ConditionFields } from '../workshop/effects/EffectFields.tsx'

const UNIT_FLAGS = { DAMAGED: 'damaged', EQUIPPED: 'equipped', CONNECTED: 'connected' } as const
const FLAG_VALUE = { ANY: '', YES: 'true', NO: 'false' } as const

function ConditionParameters({ condition, text, onChange }: {
  condition: CardCondition; text: GameText; onChange: (condition: CardCondition) => void
}) {
  const cards = useContext(WorkshopCardReferences)
  const labels = text.development
  const unit = condition.type === CONDITION.UNIT_COUNT
  const summons = condition.type === CONDITION.GAME_STAT && condition.stat === STAT.SUMMONS
  const selectsCard = unit || summons || condition.type === CONDITION.HAND_CARD
  const minimum = condition.min ?? DEFAULT_CONDITION_MINIMUM
  const filter = (changes: Partial<CardFilter>) => onChange({ ...condition, filter: { ...condition.filter, ...changes } })
  const flags = {
    [UNIT_FLAGS.DAMAGED]: labels.conditionDamaged,
    [UNIT_FLAGS.EQUIPPED]: labels.conditionEquipped,
    [UNIT_FLAGS.CONNECTED]: labels.conditionConnected,
  }

  return <>
    <label>{labels.conditionMaximum}<input type="number" min={minimum} max={Number.MAX_SAFE_INTEGER}
      value={condition.max ?? ''} placeholder={text.workshopEffects.any} onChange={event => {
        const input = event.currentTarget
        const max = input.value ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(minimum, Math.trunc(input.valueAsNumber))) : undefined

        if (max === undefined || Number.isSafeInteger(max)) onChange({ ...condition, max })
      }} /></label>
    {selectsCard && <label>{text.workshopEffects.card}<select value={(summons ? condition.cardId : condition.filter?.cardId) ?? ''}
      onChange={event => {
        const cardId = event.currentTarget.value || undefined

        if (summons) onChange({ ...condition, cardId })
        else filter({ cardId })
      }}>
      <option value="">{text.workshopEffects.any}</option>
      {cards.filter(card => !(unit || summons) || card.type === CARD_TYPES.UNIT)
        .map(card => <option key={card.id} value={card.id}>{text.cards[card.id]?.name ?? card.id}</option>)}
    </select></label>}
    {unit && Object.values(UNIT_FLAGS).map(key => <label key={key}>{flags[key]}
      <select value={condition.filter?.[key] === undefined ? FLAG_VALUE.ANY : String(condition.filter[key])}
        onChange={event => {
          const value = event.currentTarget.value

          filter({ [key]: value === FLAG_VALUE.ANY ? undefined : value === FLAG_VALUE.YES })
        }}>
        <option value={FLAG_VALUE.ANY}>{text.workshopEffects.any}</option>
        <option value={FLAG_VALUE.YES}>{labels.conditionYes}</option>
        <option value={FLAG_VALUE.NO}>{labels.conditionNo}</option>
      </select>
    </label>)}
    {unit && <label>{text.workshopEffects.status}<select value={condition.filter?.status ?? ''}
      onChange={event => filter({ status: event.currentTarget.value || undefined })}>
      <option value="">{text.workshopEffects.any}</option>
      {WORKSHOP_STATUSES.map(status => <option key={status} value={status}>{text.keywords[status]?.name ?? status}</option>)}
    </select></label>}
  </>
}

export function CatalogConditionFields({ label, conditions, text, onChange }: {
  label: string; conditions?: CardCondition[]
  text: GameText; onChange: (conditions: CardCondition[] | undefined) => void
}) {
  return <ConditionFields label={label} conditions={conditions} text={text}
    renderExtraFields={(condition, update) => <ConditionParameters condition={condition} text={text} onChange={update} />}
    onChange={next => onChange(next.length ? next : undefined)} />
}
