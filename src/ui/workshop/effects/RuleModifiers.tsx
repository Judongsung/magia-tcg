import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { EFFECT, EFFECT_TARGET, cardBuffZone } from '../../../constants/cards/effects.ts'
import { FACTION_ORDER } from '../../../constants/factions.ts'
import { CARD_DRAFT_LIMITS, MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { UNIT_TARGETS } from '../../../game/cards/effectSpecs.ts'
import { EFFECT_MODIFIERS } from '../../../data/workshop/effects/modifiers.ts'
import { WORKSHOP_TAGS as TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import type { CardEffect, CardFilter } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'

export function RuleModifiers({ rule, text, onChange }: {
  rule: CardEffect; text: GameText; onChange: (changes: Partial<CardEffect>) => void
}) {
  const spec = EFFECT_MODIFIERS[rule.type]
  const labels = text.workshopEffects

  const affectsUnits = UNIT_TARGETS.some(target => target === rule.target || target === rule.secondaryTarget)
    || rule.target === EFFECT_TARGET.CHOSEN_ENEMY || rule.target === EFFECT_TARGET.RANDOM_ENEMY
    || rule.replaceIfBoardFull || rule.target === EFFECT_TARGET.BRANCH_TARGET || rule.type === EFFECT.SHUFFLE_BOARD || rule.type === EFFECT.ABSORB_FRIENDLY_UNITS

  if (!spec && !affectsUnits && rule.type !== EFFECT.APPLY_STATUS) return null

  function filter(changes: Partial<CardFilter>) {
    onChange({ filter: { ...rule.filter, ...changes } })
  }

  return <details className="card-workshop__wide workshop-setting__details"><summary>{labels.advanced}</summary>
    <div className="workshop-setting__inputs">
      {rule.type === EFFECT.DAMAGE && <label>{labels.params.damageScale}<select value={rule.amountPerFriendlyUnit?.tag ?? ''}
        onChange={event => onChange({ amountPerFriendlyUnit: event.currentTarget.value ? { tag: event.currentTarget.value } : undefined })}>
        <option value="">{labels.params.fixedAmount}</option>
        {TAGS.map(tag => <option key={tag} value={tag}>{labels.params.unitCountAmount.replace('{tag}', text.keywords[tag]?.name ?? text.cardFrame.tags[tag] ?? tag)}</option>)}
      </select></label>}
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
      {spec?.filter && <>
        <label>{labels.params.filterType}<select value={rule.filter?.type ?? ''} onChange={event => filter({ type: event.currentTarget.value || undefined })}>
          <option value="">{labels.any}</option>
          {Object.values(CARD_TYPES).map(type => <option key={type} value={type}>{text.cardFrame.types[type]}</option>)}
        </select></label>
        <label>{labels.params.filterMaxCost}<input type="number" min={CARD_DRAFT_LIMITS.MIN_COST} max={Number.MAX_SAFE_INTEGER}
          value={rule.filter?.maxCost ?? ''} placeholder={labels.any} onChange={event => {
            const input = event.currentTarget
            const maxCost = input.value === '' ? undefined : input.valueAsNumber

            if (maxCost === undefined || (Number.isSafeInteger(maxCost) && maxCost >= CARD_DRAFT_LIMITS.MIN_COST)) filter({ maxCost })
          }} /></label>
        <label>{labels.params.filterTag}<select value={rule.filter?.tag ?? ''} onChange={event => filter({ tag: event.currentTarget.value || undefined })}>
          <option value="">{labels.any}</option>
          {TAGS.map(id => <option key={id} value={id}>{text.keywords[id]?.name ?? text.cardFrame.tags[id] ?? id}</option>)}
        </select></label>
        {[EFFECT.SEARCH_CARD, EFFECT.DISCOVER_CARD, EFFECT.TRANSFORM_ZONE_CARDS].some(type => type === rule.type) &&
          <label>{labels.params.filterFaction}<select value={rule.filter?.faction ?? ''} onChange={event => filter({ faction: event.currentTarget.value || undefined })}>
            <option value="">{labels.any}</option>
            {FACTION_ORDER.map(id => <option key={id} value={id}>{text.catalog.factions[id]}</option>)}
          </select></label>}
      </>}
    </div>
  </details>
}
