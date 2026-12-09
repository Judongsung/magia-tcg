import { STATUS } from '../../../constants/battle/mechanics.ts'
import { EFFECT, EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { WORKSHOP_STATUSES } from '../../../data/workshop/effects/effectSpecs.ts'
import type { CardEffect } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { SelectField } from './SettingPanel.tsx'
import { keywordNames } from './settingFields.ts'

function AmountField({ label, amount, max = Number.MAX_SAFE_INTEGER, onChange }: {
  label: string; amount: number; max?: number; onChange: (value: number) => void
}) {
  return <label>{label}<input type="number" min={1} max={max} value={amount}
    onChange={event => onChange(Math.min(max, Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1)))} /></label>
}

export function StatusRuleFields({ rule, text, onChange }: {
  rule: CardEffect; text: GameText; onChange: (changes: Partial<CardEffect>) => void
}) {
  const labels = text.workshopEffects
  const params = labels.params
  const names = keywordNames(text)

  function condition(label: string, status: string | undefined, update: (status: string) => void) {
    return <SelectField label={label} value={status ?? ''} options={['', ...WORKSHOP_STATUSES]}
      names={{ ...names, '': labels.any }} onChange={update} />
  }

  if (rule.type === EFFECT.DAMAGE) {
    const damage = rule.amountIfTargetHasStatus

    return <>
      {condition(params.damageCondition, damage?.status, status => onChange({
        amountIfTargetHasStatus: status ? { status, amount: damage?.amount ?? rule.amount ?? 1 } : undefined,
      }))}
      {damage && <AmountField label={params.alternateDamage} amount={damage.amount}
        onChange={amount => onChange({ amountIfTargetHasStatus: { ...damage, amount } })} />}
    </>
  }
  if (rule.type !== EFFECT.APPLY_STATUS) return null

  const alternate = rule.ifTargetHasStatus
  const draw = rule.drawIfTargetAlreadyHasStatus
  const updateAlternate = (changes: Partial<NonNullable<CardEffect['ifTargetHasStatus']>>) => {
    if (alternate) onChange({ ifTargetHasStatus: { ...alternate, ...changes } })
  }

  return <>
    <SelectField label={params.applierSide} value={rule.applierSide ?? EFFECT_SIDE.FRIENDLY}
      options={Object.values(EFFECT_SIDE)} names={labels.sides} onChange={applierSide => onChange({ applierSide })} />
    {condition(params.replacementCondition, alternate?.status, status => onChange({
      ifTargetHasStatus: status ? { applyStatus: rule.status ?? STATUS.POISON, stacks: 1, ...alternate, status } : undefined,
    }))}
    {alternate && <>
      <SelectField label={params.alternateStatus} value={alternate.applyStatus} options={WORKSHOP_STATUSES}
        names={names} onChange={applyStatus => updateAlternate({ applyStatus, duration: undefined })} />
      <AmountField label={params.alternateStacks} amount={alternate.stacks ?? 1}
        onChange={stacks => updateAlternate({ stacks })} />
      {alternate.applyStatus !== STATUS.POISON && <label className="workshop-effects__optional">
        <input type="checkbox" checked={alternate.duration === null}
          onChange={event => updateAlternate({ duration: event.currentTarget.checked ? null : undefined })} />
        {params.unlimitedAlternate}
      </label>}
      {alternate.duration !== null && (alternate.applyStatus === STATUS.COOLING || alternate.duration !== undefined) &&
        <label>{params.alternateDuration}<input type="number" min={1} value={alternate.duration ?? ''} placeholder={labels.defaultValue}
          onChange={event => updateAlternate({ duration: event.currentTarget.value
            ? Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1) : undefined })} /></label>}
    </>}
    {condition(params.drawCondition, draw?.status, status => onChange({
      drawIfTargetAlreadyHasStatus: status ? { status, amount: draw?.amount ?? 1 } : undefined,
    }))}
    {draw && <AmountField label={params.extraDraw} amount={draw.amount} max={MAX_EFFECT_CARD_COUNT}
      onChange={amount => onChange({ drawIfTargetAlreadyHasStatus: { ...draw, amount } })} />}
  </>
}
