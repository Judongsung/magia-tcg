import { EFFECT, TRIGGER } from '../../constants/cards/effects.ts'
import { OPTION_NUMBER_PLACEHOLDER } from '../../constants/workshop.ts'
import { EFFECT_SPECS, RULE_PARAM } from '../../data/workshop/effects/effectSpecs.ts'
import type { CardDefinition, CardEffect } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { RuleParameters } from '../workshop/effects/RuleParameters.tsx'
import { CatalogConditionFields } from './CatalogConditionFields.tsx'

interface EffectFieldsProps {
  effects: CardEffect[]
  cardType: CardDefinition['type']
  text: GameText
  onChange: (effects: CardEffect[]) => void
  editConditions?: boolean
  showParameters?: boolean
}

function hasEditableParameters(rule: CardEffect) {
  const params = EFFECT_SPECS[rule.type]?.params

  return Object.hasOwn(EFFECT_SPECS, rule.type) && !rule.options && !rule.branches
    && !params?.includes(RULE_PARAM.OPTIONS) && !params?.includes(RULE_PARAM.BRANCHES)
}

export function EditableEffects({ effects, cardType, text, onChange, editConditions = false, showParameters = true }: EffectFieldsProps) {
  const labels = text.workshopEffects
  const rows = effects.map((rule, index) => ({ rule, index })).filter(({ rule }) => editConditions || hasEditableParameters(rule))

  if (!rows.length) return null

  return <fieldset className="card-workshop__wide workshop-conditions">
    <legend>{labels.effect}</legend>
    {rows.map(({ rule, index }) => {
      const update = (changes: Partial<CardEffect>) => onChange(effects.map((item, position) =>
        position === index ? { ...item, ...changes } : item))

      return <details className="workshop-setting" key={index}>
        <summary>{index + 1}. {labels.names[rule.type] ?? rule.type}</summary>
        {showParameters && hasEditableParameters(rule) && <div className="workshop-setting__inputs">
          <RuleParameters cardType={cardType} trigger={rule.trigger ?? TRIGGER.PLAY} rule={rule} text={text} onChange={update} />
        </div>}
        {editConditions && <div className="workshop-setting__body">
          <CatalogConditionFields label={labels.condition} conditions={rule.conditions} text={text}
            onChange={conditions => update({ conditions })} />
          {rule.effects && <EditableEffects effects={rule.effects} cardType={cardType} text={text} editConditions showParameters={false}
            onChange={effects => update({ effects })} />}
          {rule.options?.map((option, position) => {
            const label = labels.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(position + 1))
            const change = (changes: Partial<typeof option>) => update({ options: rule.options?.map(item =>
              item === option ? { ...item, ...changes } : item) })

            return <fieldset className="workshop-conditions" key={option.id}>
              <legend>{label}</legend>
              {rule.type === EFFECT.CHOOSE_ONE && <CatalogConditionFields label={labels.condition} conditions={option.conditions} text={text}
                onChange={conditions => change({ conditions })} />}
              <EditableEffects effects={option.effects} cardType={cardType} text={text} editConditions showParameters={false}
                onChange={effects => change({ effects })} />
            </fieldset>
          })}
          {rule.branches?.map((branch, position) => <fieldset className="workshop-conditions" key={position}>
            <legend>{labels.branches[String(branch.kind)]}</legend>
            <EditableEffects effects={branch.effects} cardType={cardType} text={text} editConditions showParameters={false}
              onChange={effects => update({ branches: rule.branches?.map(item => item === branch ? { ...item, effects } : item) })} />
          </fieldset>)}
        </div>}
      </details>
    })}
  </fieldset>
}
