import { useContext } from 'react'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { OFFICIAL_CARD_FACTIONS } from '../../../constants/factions.ts'
import { CARD_DRAFT_LIMITS } from '../../../constants/workshop.ts'
import { WORKSHOP_TAGS as TAGS } from '../../../workshop/effects/effectSpecs.ts'
import { usesCardFilter } from '../../../workshop/effects/modifiers.ts'
import type { CardEffect, CardFilter } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { WorkshopCardReferences } from './cardReferences.ts'

const COLLECTIBLE = { ANY: '', YES: 'true', NO: 'false' } as const
const COST_FIELDS = [
  { key: 'minCost', label: 'filterMinCost' },
  { key: 'maxCost', label: 'filterMaxCost' },
] as const

export function FilterCardField({ text, label, value, unitsOnly, projectsOnly, excludeId, onChange }: {
  text: GameText; label: string; value?: string; unitsOnly?: boolean; projectsOnly?: boolean; excludeId?: string; onChange: (id?: string) => void
}) {
  const cards = useContext(WorkshopCardReferences)

  return <label>{label}<select value={value ?? ''} onChange={event => onChange(event.currentTarget.value || undefined)}>
    <option value="">{text.workshopEffects.any}</option>
    {cards.filter(card => card.id !== excludeId && (!unitsOnly || card.type === CARD_TYPES.UNIT) && (!projectsOnly || card.type === CARD_TYPES.PROJECT))
      .map(card => <option key={card.id} value={card.id}>{text.cards[card.id]?.name ?? card.id}</option>)}
  </select></label>
}

export function RuleFilterFields({ rule, text, onChange }: {
  rule: CardEffect; text: GameText; onChange: (changes: Partial<CardEffect>) => void
}) {
  const labels = text.workshopEffects
  const cardFilter = usesCardFilter(rule.type, rule.target)
  const collectible = rule.filter ? rule.filter.collectible : rule.type === EFFECT.CREATE_RANDOM_CARD ? true : undefined

  function filter(changes: Partial<CardFilter>) {
    onChange({ filter: { ...(rule.filter ?? { collectible }), ...changes } })
  }

  return <>
    <label>{labels.params.filterType}<select value={rule.filter?.type ?? ''} onChange={event => filter({ type: event.currentTarget.value || undefined })}>
      <option value="">{labels.any}</option>
      {Object.values(CARD_TYPES).map(type => <option key={type} value={type}>{text.cardFrame.types[type]}</option>)}
    </select></label>
    {COST_FIELDS.map(({ key, label }) => <label key={key}>{labels.params[label]}<input type="number"
      min={CARD_DRAFT_LIMITS.MIN_COST} max={Number.MAX_SAFE_INTEGER}
      value={rule.filter?.[key] ?? ''} placeholder={labels.any} onChange={event => {
        const input = event.currentTarget
        const cost = input.value === '' ? undefined : input.valueAsNumber

        if (cost === undefined || (Number.isSafeInteger(cost) && cost >= CARD_DRAFT_LIMITS.MIN_COST)) filter({ [key]: cost })
      }} /></label>)}
    <label>{labels.params.filterTag}<select value={rule.filter?.tag ?? ''} onChange={event => filter({ tag: event.currentTarget.value || undefined })}>
      <option value="">{labels.any}</option>
      {TAGS.map(id => <option key={id} value={id}>{text.keywords[id]?.name ?? text.cardFrame.tags[id] ?? id}</option>)}
    </select></label>
    {rule.type !== EFFECT.SEARCH_CARD && <FilterCardField label={labels.params.filterCard} value={rule.filter?.cardId}
      unitsOnly={!cardFilter} text={text} onChange={cardId => filter({ cardId })} />}
    {cardFilter && <>
      <FilterCardField label={labels.params.excludeCard} value={rule.filter?.excludeCardId}
        text={text} onChange={excludeCardId => filter({ excludeCardId })} />
      <label>{labels.params.excludeTag}<select value={rule.filter?.excludeTag ?? ''}
        onChange={event => filter({ excludeTag: event.currentTarget.value || undefined })}>
        <option value="">{labels.any}</option>
        {TAGS.map(id => <option key={id} value={id}>{text.keywords[id]?.name ?? text.cardFrame.tags[id] ?? id}</option>)}
      </select></label>
      <label>{labels.params.filterFaction}<select value={rule.filter?.faction ?? ''} onChange={event => filter({ faction: event.currentTarget.value || undefined })}>
        <option value="">{labels.any}</option>
        {OFFICIAL_CARD_FACTIONS.map(id => <option key={id} value={id}>{text.catalog.factions[id]}</option>)}
      </select></label>
      <label>{labels.params.collectible}<select value={collectible === undefined ? COLLECTIBLE.ANY : String(collectible)}
        onChange={event => filter({ collectible: event.currentTarget.value === COLLECTIBLE.ANY ? undefined : event.currentTarget.value === COLLECTIBLE.YES })}>
        <option value={COLLECTIBLE.ANY}>{labels.any}</option>
        <option value={COLLECTIBLE.YES}>{labels.params.collectibleOnly}</option>
        {rule.type !== EFFECT.DISCOVER_CARD && <option value={COLLECTIBLE.NO}>{labels.params.generatedOnly}</option>}
      </select></label>
    </>}
  </>
}
