import { StatusRuleFields } from './StatusRuleFields.tsx'
import { RuleFilterFields } from './RuleFilterFields.tsx'
import { UnitBonusFields } from './UnitBonusFields.tsx'
import { EFFECT, EFFECT_TARGET, cardBuffZone } from '../../../constants/cards/effects.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { UNIT_TARGETS } from '../../../game/cards/effectSpecs.ts'
import { EFFECT_MODIFIERS } from '../../../data/workshop/effects/modifiers.ts'
import { WORKSHOP_TAGS as TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import type { CardEffect } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'

export function RuleModifiers({ rule, text, afterSacrifice, onChange }: {
  rule: CardEffect; afterSacrifice?: boolean; text: GameText; onChange: (changes: Partial<CardEffect>) => void
}) {
  const spec = EFFECT_MODIFIERS[rule.type]
  const labels = text.workshopEffects

  const affectsUnits = UNIT_TARGETS.some(target => target === rule.target || target === rule.secondaryTarget)
    || rule.target === EFFECT_TARGET.CHOSEN_ENEMY || rule.target === EFFECT_TARGET.RANDOM_ENEMY
    || rule.replaceIfBoardFull || rule.target === EFFECT_TARGET.BRANCH_TARGET || rule.type === EFFECT.SHUFFLE_BOARD || rule.type === EFFECT.ABSORB_FRIENDLY_UNITS

  if (!spec && !affectsUnits && rule.type !== EFFECT.APPLY_STATUS) return null

  return <details className="card-workshop__wide workshop-setting__details"><summary>{labels.advanced}</summary>
    <div className="workshop-setting__inputs">
      {rule.type === EFFECT.DAMAGE && <label>{labels.params.damageScale}<select value={rule.amountPerFriendlyUnit?.tag ?? ''}
        onChange={event => onChange({ amountPerFriendlyUnit: event.currentTarget.value ? { tag: event.currentTarget.value } : undefined })}>
        <option value="">{labels.params.fixedAmount}</option>
        {TAGS.map(tag => <option key={tag} value={tag}>{labels.params.unitCountAmount.replace('{tag}', text.keywords[tag]?.name ?? text.cardFrame.tags[tag] ?? tag)}</option>)}
      </select></label>}
      {rule.type === EFFECT.SUMMON && <label className="workshop-effects__optional">
        <input type="checkbox" checked={Boolean(rule.oncePerGameKey)}
          onChange={event => onChange({ oncePerGameKey: event.currentTarget.checked ? crypto.randomUUID() : undefined })} />
        {labels.params.oncePerGame}
      </label>}
      <StatusRuleFields rule={rule} text={text} onChange={onChange} />
      {affectsUnits && <label className="workshop-effects__optional">
        <input type="checkbox" checked={rule.includeImmune ?? false} onChange={event => onChange({ includeImmune: event.currentTarget.checked || undefined })} />
        {labels.params.includeImmune}</label>}
      {spec?.flags?.map(key => <label className="workshop-effects__optional" key={key}>
        <input type="checkbox" checked={rule[key] ?? false} onChange={event => onChange({ [key]: event.currentTarget.checked })} />
        {labels.params[key]}</label>)}
      {spec?.numbers?.map(key => <label key={key}>{labels.params[key]}<input type="number" min={0} max={MAX_EFFECT_CARD_COUNT}
        value={rule[key] ?? 0} onChange={event => onChange({ [key]: Math.min(MAX_EFFECT_CARD_COUNT, Math.max(0, Math.trunc(event.currentTarget.valueAsNumber) || 0)) })} /></label>)}
      {rule.type === EFFECT.SEARCH_CARD && <label>{labels.fields.amount}
        <input type="number" min={1} max={MAX_EFFECT_CARD_COUNT} value={rule.amount ?? 1}
          onChange={event => onChange({ amount: Math.min(MAX_EFFECT_CARD_COUNT, Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1)) })} />
      </label>}
      {(rule.type === EFFECT.APPLY_STATUS || (rule.type === EFFECT.BUFF && !cardBuffZone(rule.target))) && <label>{labels.params.duration}<input type="number" min={1} value={rule.duration ?? ''}
        placeholder={labels.defaultValue} onChange={event => onChange({ duration: event.currentTarget.value ? Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1) : undefined })} /></label>}
      {rule.target === EFFECT_TARGET.ENEMIES_FACING_ALLIES && <label>{labels.params.originFilterTag}<select value={rule.originFilter?.tag ?? ''}
        onChange={event => onChange({ originFilter: event.currentTarget.value ? { tag: event.currentTarget.value } : undefined })}>
        <option value="">{labels.any}</option>
        {TAGS.map(tag => <option key={tag} value={tag}>{text.cardFrame.tags[tag] ?? tag}</option>)}
      </select></label>}
      {spec?.filter && <RuleFilterFields rule={rule} text={text} onChange={onChange} />}
      <UnitBonusFields rule={rule} text={text} afterSacrifice={afterSacrifice} onChange={onChange} />
    </div>
  </details>
}
