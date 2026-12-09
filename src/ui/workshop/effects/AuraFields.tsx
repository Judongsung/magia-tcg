import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { AURA_ATTACK_SOURCE, AURA_TYPE, EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { WORKSHOP_AURA_TARGETS, WORKSHOP_AURA_TYPES } from '../../../constants/workshop.ts'
import type { AuraAbility } from '../../../data/workshop/effects/abilities.ts'
import { EFFECT_FIELD, WORKSHOP_TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import type { GameText } from '../../../locales/types.ts'
import { SelectField } from './SettingPanel.tsx'
import { keywordNames } from './settingFields.ts'

const SCALES = ['attackScale', 'healthScale'] as const

export function AuraFields({ row, text, onChange }: {
  row: AuraAbility; text: GameText; onChange: (changes: Partial<AuraAbility>) => void
}) {
  const labels = text.workshopEffects

  return <>
    <SelectField label={labels.target} value={row.target ?? EFFECT_TARGET.SELF} options={WORKSHOP_AURA_TARGETS} names={labels.targets}
      onChange={target => onChange({ target })} />
    <SelectField label={labels.effect} value={row.auraType ?? AURA_TYPE.GRANT_TAG} options={WORKSHOP_AURA_TYPES} names={labels.params}
      onChange={auraType => onChange({ auraType, attackFrom: undefined,
        attackScale: auraType === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK ? 1 : undefined,
        healthScale: auraType === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK ? 1 : undefined,
        attack: auraType === AURA_TYPE.STAT ? 1 : undefined, health: undefined,
        reduction: auraType === AURA_TYPE.DAMAGE_REDUCTION ? 1 : undefined, tag: auraType === AURA_TYPE.GRANT_TAG ? COMBAT_TAGS.STEALTH : undefined })} />
    <label className="workshop-effects__optional"><input type="checkbox" checked={row.includeImmune ?? false}
      onChange={e => onChange({ includeImmune: e.currentTarget.checked || undefined })} />{labels.params.includeImmune}</label>
    <label className="workshop-effects__optional"><input type="checkbox" checked={row.sourceInFormation ?? false}
      onChange={e => onChange({ sourceInFormation: e.currentTarget.checked || undefined })} />{labels.params.sourceInFormation}</label>
    <SelectField label={labels.params.filterTag} value={row.filterTag ?? ''} options={['', ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), '': labels.any }}
      onChange={tag => onChange({ filterTag: tag || undefined })} />
    {row.auraType === AURA_TYPE.STAT && ([EFFECT_FIELD.ATTACK, EFFECT_FIELD.HEALTH] as const).map(key => <label key={key}>{labels.fields[key]}
      <input type="number" value={row[key] ?? 0} onChange={e => onChange({ [key]: Math.trunc(e.currentTarget.valueAsNumber) || 0 })} /></label>)}
    {row.auraType === AURA_TYPE.DAMAGE_REDUCTION && <label>{labels.params.damageReduction}<input type="number" min={0} value={row.reduction ?? 0}
      onChange={e => onChange({ reduction: Math.max(0, Math.trunc(e.currentTarget.valueAsNumber) || 0) })} /></label>}
    {(!row.auraType || row.auraType === AURA_TYPE.GRANT_TAG) && <SelectField label={labels.params.tag} value={row.tag} options={Object.values(COMBAT_TAGS)} names={keywordNames(text)}
      onChange={tag => onChange({ tag })} />}
    <label>{labels.conditionConnected}<select value={row.connected === undefined ? '' : Number(row.connected)}
      onChange={event => onChange({ connected: event.currentTarget.value ? Boolean(Number(event.currentTarget.value)) : undefined })}>
      <option value="">{labels.any}</option>
      <option value={1}>{labels.conditionYes}</option>
      <option value={0}>{labels.conditionNo}</option>
    </select></label>
    {row.auraType === AURA_TYPE.STAT && <label className="workshop-effects__optional">
      <input type="checkbox" checked={row.attackFrom === AURA_ATTACK_SOURCE}
        onChange={event => onChange({ attackFrom: event.currentTarget.checked ? AURA_ATTACK_SOURCE : undefined })} />
      {labels.params.attackFromSource}
    </label>}
    {row.auraType === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK && SCALES.map(key =>
      <label key={key}>{labels.params[key]}<input type="number" value={row[key] ?? 0}
        onChange={event => onChange({ [key]: Math.trunc(event.currentTarget.valueAsNumber) || 0 })} /></label>)}
  </>
}
