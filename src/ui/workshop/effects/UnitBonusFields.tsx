import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { SUMMON_STAT_BONUS_FROM_SACRIFICE } from '../../../constants/cards/effects.ts'
import { CARD_DRAFT_LIMITS } from '../../../constants/workshop.ts'
import type { CardEffect, StatBonus, SummonTransform } from '../../../game/cards/definition.ts'
import { supportsHandStatBonus, supportsSummonTransform } from '../../../game/cards/effectSpecs.ts'
import type { GameText } from '../../../locales/types.ts'
import { WorkshopChips } from '../shared/WorkshopChips.tsx'
import { keywordNames } from './settingFields.ts'

const TAG_PLACEHOLDER = '{tag}'

export function GrantedTagsField({ tags = [], text, onChange }: {
  tags?: string[]; text: GameText; onChange: (tags?: string[]) => void
}) {
  const names = keywordNames(text)
  const available = Object.values(COMBAT_TAGS).filter(tag => !tags.includes(tag))
  const label = text.workshopEffects.params.grantTags
  const chips = tags.map(id => ({
    id, name: names[id] ?? id, removeLabel: text.workshop.removeTag.replace(TAG_PLACEHOLDER, names[id] ?? id),
  }))

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{label}</legend>
    <select aria-label={label} value="" disabled={!available.length} onChange={event => onChange([...tags, event.currentTarget.value])}>
      <option value="" disabled>{text.workshop.addTag}</option>
      {available.map(tag => <option key={tag} value={tag}>{names[tag] ?? tag}</option>)}
    </select>
    <WorkshopChips label={label} chips={chips} onRemove={index => onChange(tags.length === 1 ? undefined : tags.filter((_, i) => i !== index))} />
  </fieldset>
}

function NumberField({ label, value, min, onChange }: {
  label: string; value?: number; min?: number; onChange: (value?: number) => void
}) {
  return <label>{label}<input type="number" min={min} value={value ?? ''} onChange={event => {
    const input = event.currentTarget

    if (!input.value) onChange(undefined)
    else if (Number.isSafeInteger(input.valueAsNumber)) onChange(Math.max(min ?? Number.MIN_SAFE_INTEGER, input.valueAsNumber))
  }} /></label>
}

function BonusFields({ bonus, attackLabel, healthLabel, onChange }: {
  bonus?: StatBonus; attackLabel: string; healthLabel: string; onChange: (bonus?: StatBonus) => void
}) {
  function update(attack = 0, health = 0) {
    onChange(attack || health ? { attack, health } : undefined)
  }

  return <>
    <NumberField label={attackLabel} value={bonus?.attack} onChange={attack => update(attack, bonus?.health)} />
    <NumberField label={healthLabel} value={bonus?.health} onChange={health => update(bonus?.attack, health)} />
  </>
}

export function UnitBonusFields({ rule, text, afterSacrifice, onChange }: {
  rule: CardEffect; text: GameText; afterSacrifice?: boolean; onChange: (changes: Partial<CardEffect>) => void
}) {
  const labels = text.workshopEffects.params

  if (supportsHandStatBonus(rule)) return <BonusFields bonus={rule.handStatBonus} attackLabel={labels.handAttack}
    healthLabel={labels.handHealth} onChange={handStatBonus => onChange({ handStatBonus })} />
  if (!supportsSummonTransform(rule)) return null

  const transform = rule.summonTransform ?? {}
  const inherit = transform.statBonus === SUMMON_STAT_BONUS_FROM_SACRIFICE

  function update(changes: SummonTransform) {
    const next = { ...transform, ...changes }

    onChange({ summonTransform: Object.values(next).some(value => value !== undefined) ? next : undefined })
  }

  return <>
    <NumberField label={labels.baseAttack} min={CARD_DRAFT_LIMITS.MIN_ATTACK} value={transform.baseAttack}
      onChange={baseAttack => update({ baseAttack })} />
    <NumberField label={labels.baseHealth} min={CARD_DRAFT_LIMITS.MIN_HEALTH} value={transform.baseHealth}
      onChange={baseHealth => update({ baseHealth })} />
    {(afterSacrifice || inherit) && <label className="workshop-effects__optional">
      <input type="checkbox" checked={inherit} onChange={event => update({
        statBonus: event.currentTarget.checked ? SUMMON_STAT_BONUS_FROM_SACRIFICE : undefined,
      })} />{labels.inheritStats}
    </label>}
    {typeof transform.statBonus !== 'string' && <BonusFields bonus={transform.statBonus}
      attackLabel={labels.summonAttack} healthLabel={labels.summonHealth} onChange={statBonus => update({ statBonus })} />}
    <label className="workshop-effects__optional">
      <input type="checkbox" checked={transform.suppressIntrinsicAuras ?? false}
        onChange={event => update({ suppressIntrinsicAuras: event.currentTarget.checked || undefined })} />
      {labels.suppressIntrinsicAuras}
    </label>
    <GrantedTagsField tags={transform.grantTags} text={text} onChange={grantTags => update({ grantTags })} />
  </>
}
