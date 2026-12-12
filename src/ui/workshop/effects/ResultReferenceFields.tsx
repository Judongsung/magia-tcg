import { useState } from 'react'
import { BATTLE_VALUE } from '../../../constants/battle/values.ts'
import { RESULT_FIELD, RESULT_USE, type ResultUse } from '../../../constants/cards/results.ts'
import { WORKSHOP_STATUSES, WORKSHOP_TAGS } from '../../../workshop/effects/effectSpecs.ts'
import type { CardEffect, ResultReference } from '../../../game/cards/definition.ts'
import { resultFields, resultUses, supportsDamageMultiplier } from '../../../game/cards/resultReferences.ts'
import type { GameText } from '../../../locales/types.ts'
import { OptionalNumber, SelectField } from './SettingPanel.tsx'
import { keywordNames } from './settingFields.ts'

interface Props {
  sources: CardEffect[]
  rule: CardEffect
  text: GameText
  onChange: (changes: Partial<CardEffect>) => void
}

function referenceKey(ref: ResultReference) {
  return ref.resultIndex + '/' + ref.field
}

export function ResultReferenceFields({ sources, rule, text, onChange }: Props) {
  const labels = text.workshopEffects
  const params = labels.params
  const [open, setOpen] = useState(!!rule.resultRefs)
  const uses = resultUses(rule)
  const refs = rule.resultRefs ?? {}
  const fields = Object.values(RESULT_USE).flatMap(use => {
    const current = refs[use]
    const options = uses.includes(use) ? sources.flatMap((source, resultIndex) => {
      if (source.trigger !== rule.trigger || source.activeZone !== rule.activeZone) return []

      return resultFields(source, use).map(field => ({
        resultIndex, field, name: (resultIndex + 1) + '. ' + labels.names[source.type] + ' · ' + labels.resultFields[field],
      }))
    }) : []
    if (!current && !options.length) return []

    function update(ref?: ResultReference) {
      const resultRefs = { ...refs }

      if (ref) resultRefs[use] = ref
      else delete resultRefs[use]
      onChange({ resultRefs: Object.keys(resultRefs).length ? resultRefs : undefined,
        ...(!ref && use === RESULT_USE.AMOUNT && rule.amount === undefined && { amount: 1 }) })
    }

    return <div className="card-workshop__wide workshop-setting__inputs" key={use}>
      <label>{labels.resultUses[use]}
        <select value={current ? referenceKey(current) : ''} onChange={event => {
          const selected = options.find(item => referenceKey(item) === event.currentTarget.value)

          update(selected && { resultIndex: selected.resultIndex, field: selected.field,
            ...(selected.field === RESULT_FIELD.PRIOR_STATUS && { status: sources[selected.resultIndex].status }) })
        }}>
          <option value="">{params.noResult}</option>
          {current && !options.some(item => referenceKey(item) === referenceKey(current))
            && <option disabled value={referenceKey(current)}>{params.brokenResult}</option>}
          {options.map(item => <option key={referenceKey(item)} value={referenceKey(item)}>{item.name}</option>)}
        </select>
      </label>
      {current && <ReferenceParameters rule={rule} use={use} refValue={current} text={text} onChange={update} />}
    </div>
  })

  if (!fields.length) return null

  return <details className="card-workshop__wide workshop-setting__details" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{params.results}</summary>
    {fields}
  </details>
}

function ReferenceParameters({ rule, use, refValue: ref, text, onChange }: {
  rule: CardEffect; use: ResultUse; refValue: ResultReference; text: GameText; onChange: (ref: ResultReference) => void
}) {
  const labels = text.workshopEffects
  const params = labels.params
  const tagged = typeof ref.multiplier === 'object' ? ref.multiplier : undefined
  const base = typeof ref.multiplier === 'number' ? ref.multiplier : tagged?.base

  return <>
    {ref.field === RESULT_FIELD.PRIOR_STATUS && <SelectField label={labels.status} options={WORKSHOP_STATUSES}
      names={keywordNames(text)} value={ref.status} onChange={status => onChange({ ...ref, status })} />}
    {use === RESULT_USE.CONDITION ? <>
      <OptionalNumber label={params.resultMin} value={ref.min} min={0} onChange={min => onChange({ ...ref, min })} />
      <OptionalNumber label={params.resultMax} value={ref.max} min={0} onChange={max => onChange({ ...ref, max })} />
    </> : use !== RESULT_USE.TARGET && <>
      <OptionalNumber label={params.resultMultiplier} value={base} min={tagged ? 0 : Number.MIN_SAFE_INTEGER}
        onChange={multiplier => onChange({ ...ref, multiplier: tagged ? { ...tagged, base: multiplier ?? 1 } : multiplier })} />
      {supportsDamageMultiplier(rule, use) && <SelectField label={params.resultDamageTag}
        options={['', ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), '': params.fixedMultiplier }}
        value={tagged?.value === BATTLE_VALUE.EFFECT_DAMAGE ? tagged.tag : ''}
        onChange={tag => onChange({ ...ref, multiplier: tag
          ? { base: Math.max(0, base ?? 1), value: BATTLE_VALUE.EFFECT_DAMAGE, tag }
          : base })} />}
      <OptionalNumber label={params.resultOffset} value={ref.offset} min={Number.MIN_SAFE_INTEGER}
        onChange={offset => onChange({ ...ref, offset })} />
    </>}
  </>
}
