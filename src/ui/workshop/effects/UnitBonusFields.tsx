import { OptionalNumber } from './SettingPanel.tsx'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { CARD_DRAFT_LIMITS } from '../../../constants/workshop.ts'
import type { CardEffect, StatBonus, SummonTransform } from '../../../game/cards/definition.ts'
import { supportsSummonTransform } from '../../../game/cards/effectSpecs.ts'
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

function BonusFields({ bonus, attackLabel, healthLabel, onChange }: {
  bonus?: StatBonus; attackLabel: string; healthLabel: string; onChange: (bonus?: StatBonus) => void
}) {
  function update(attack = 0, health = 0) {
    onChange(attack || health ? { attack, health } : undefined)
  }

  return <>
    <OptionalNumber min={Number.MIN_SAFE_INTEGER} label={attackLabel} value={bonus?.attack} onChange={attack => update(attack, bonus?.health)} />
    <OptionalNumber min={Number.MIN_SAFE_INTEGER} label={healthLabel} value={bonus?.health} onChange={health => update(bonus?.attack, health)} />
  </>
}

export function UnitBonusFields({ rule, text, onChange, unitSource }: {
  rule: CardEffect; text: GameText; onChange: (changes: Partial<CardEffect>) => void; unitSource: boolean
}) {
  const labels = text.workshopEffects.params

  if (!supportsSummonTransform(rule)) return null

  const transform = rule.summonTransform ?? {}

  function update(changes: SummonTransform, copySourceStats = rule.copySourceStats) {
    const next = { ...transform, ...changes }

    onChange({ copySourceStats, summonTransform: Object.values(next).some(value => value !== undefined) ? next : undefined })
  }

  return <>
    {rule.type === EFFECT.SUMMON && unitSource && <label className="workshop-effects__optional">
      <input type="checkbox" checked={rule.copySourceStats ?? false}
        onChange={event => update({ baseAttack: undefined, baseHealth: undefined }, event.currentTarget.checked)} />
      {labels.copySourceStats}
    </label>}
    {!rule.copySourceStats && <>
      <OptionalNumber label={labels.baseAttack} min={CARD_DRAFT_LIMITS.MIN_ATTACK} value={transform.baseAttack}
        onChange={baseAttack => update({ baseAttack })} />
      <OptionalNumber label={labels.baseHealth} min={CARD_DRAFT_LIMITS.MIN_HEALTH} value={transform.baseHealth}
        onChange={baseHealth => update({ baseHealth })} />
    </>}
    <BonusFields bonus={transform.statBonus}
      attackLabel={labels.summonAttack} healthLabel={labels.summonHealth} onChange={statBonus => update({ statBonus })} />
    <label className="workshop-effects__optional">
      <input type="checkbox" checked={transform.suppressIntrinsicAuras ?? false}
        onChange={event => update({ suppressIntrinsicAuras: event.currentTarget.checked || undefined })} />
      {labels.suppressIntrinsicAuras}
    </label>
    <GrantedTagsField tags={transform.grantTags} text={text} onChange={grantTags => update({ grantTags })} />
  </>
}
