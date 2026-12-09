import { OptionalNumber } from '../effects/SettingPanel.tsx'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { DESTROY_ON_EXILE } from '../../../constants/cards/effects.ts'
import type { CardDraft } from '../../../data/workshop/cardDraft.ts'
import { UNIT_AMOUNTS, UNIT_FLAGS, VICTORY_REASONS, type CardTraits } from '../../../data/workshop/cardRules.ts'
import type { GameText } from '../../../locales/types.ts'
import { FilterCardField } from '../effects/RuleFilterFields.tsx'
import { ProjectFields } from './ProjectFields.tsx'

export interface CardRuleProps {
  draft: CardDraft
  text: GameText
  update: (changes: Partial<CardDraft>) => void
}

export function CardRuleFields({ draft, text, update }: CardRuleProps) {
  const { type, traits = {} } = draft
  const labels = text.workshopEffects
  const names = labels.params
  const buff = traits.equipmentAttachedBuff
  const change = (patch: CardTraits) => update({ traits: { ...traits, ...patch } })

  return <>
    {type === CARD_TYPES.PROJECT && <ProjectFields draft={draft} text={text} update={update} />}
    <details className="card-workshop__wide workshop-setting__details"><summary>{names.cardRules}</summary>
      <div className="workshop-setting__inputs">
        {type === CARD_TYPES.UNIT && <>
          {UNIT_FLAGS.map(key => <label key={key} className="workshop-effects__optional">
            <input type="checkbox" checked={traits[key] ?? false}
              onChange={event => change({ [key]: event.currentTarget.checked || undefined })} />{names[key]}
          </label>)}
          <label className="workshop-effects__optional">
            <input type="checkbox" checked={traits.exileReplacement === DESTROY_ON_EXILE}
              onChange={event => change({ exileReplacement: event.currentTarget.checked ? DESTROY_ON_EXILE : undefined })} />
            {names.exileReplacement}
          </label>
          <FilterCardField label={names.evolvesOnDeathTo} value={traits.evolvesOnDeathTo} unitsOnly text={text}
            onChange={evolvesOnDeathTo => change({ evolvesOnDeathTo })} />
          {UNIT_AMOUNTS.map(key => <OptionalNumber key={key} label={names[key]} value={traits[key]} onChange={value => change({ [key]: value })} />)}
          <label className="workshop-effects__optional">
            <input type="checkbox" checked={Boolean(buff)} onChange={event =>
              change({ equipmentAttachedBuff: event.currentTarget.checked ? { health: 1 } : undefined })} />
            {names.equipmentAttachedBuff}
          </label>
          {buff && <>
            <OptionalNumber min={0} label={names.attachedAttack} value={buff.attack}
              onChange={attack => change({ equipmentAttachedBuff: { ...buff, attack } })} />
            <OptionalNumber min={0} label={names.attachedHealth} value={buff.health}
              onChange={health => change({ equipmentAttachedBuff: { ...buff, health } })} />
            <label className="workshop-effects__optional">
              <input type="checkbox" checked={buff.once ?? false} onChange={event =>
                change({ equipmentAttachedBuff: { ...buff, once: event.currentTarget.checked || undefined } })} />
              {names.firstEquipment}
            </label>
          </>}
        </>}
        {type === CARD_TYPES.EQUIPMENT && <>
          <label className="workshop-effects__optional">
            <input type="checkbox" checked={traits.extraAttackOnCombatKill ?? false}
              onChange={event => change({ extraAttackOnCombatKill: event.currentTarget.checked || undefined })} />
            {names.extraAttackOnCombatKill}
          </label>
          <OptionalNumber label={names.heroAttackWinGoal} value={traits.heroAttackWinGoal}
            onChange={heroAttackWinGoal => change({ heroAttackWinGoal })} />
        </>}
        <label>{names.victoryReason}<select value={traits.victoryReason ?? ''} onChange={event =>
          change({ victoryReason: VICTORY_REASONS.find(id => id === event.currentTarget.value) })}>
          <option value="">{labels.defaultValue}</option>
          {VICTORY_REASONS.map(reason => <option key={reason} value={reason}>{names[reason]}</option>)}
        </select></label>
      </div>
    </details>
  </>
}
