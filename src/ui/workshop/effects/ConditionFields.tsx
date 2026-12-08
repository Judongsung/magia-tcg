import { keywordNames, toggleSetting } from './settingFields.ts'
import { useContext, useState } from 'react'
import { CONDITION, DEFAULT_CONDITION_MINIMUM, EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import { FACTION_ORDER } from '../../../constants/factions.ts'
import { conditionTemplate, type DescriptionPreview } from '../../../data/workshop/effects/effectCopy.ts'
import { newCondition, type DraftCondition } from '../../../data/workshop/effects/effectDraft.ts'
import { WORKSHOP_CONDITIONS, WORKSHOP_STATS, WORKSHOP_STATUSES, WORKSHOP_TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import { statLabel } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { WorkshopCardReferences } from './cardReferences.ts'
import { ConditionParameters } from './ConditionParameters.tsx'
import { DescriptionField, SelectField, SettingPanel } from './SettingPanel.tsx'

export function ConditionFields({ label, conditions = [], previews, text, onChange }: {
  label: string; conditions?: DraftCondition[]; previews?: DescriptionPreview[]
  text: GameText; onChange: (conditions: DraftCondition[]) => void
}) {
  const labels = text.workshopEffects
  const [opened, setOpened] = useState<Set<number>>(() => new Set())

  const cards = useContext(WorkshopCardReferences)

  function change(index: number, next: DraftCondition) {
    onChange(conditions.map((condition, position) => position === index ? next : condition))
  }

  function add() {
    setOpened(previous => new Set([...previous, conditions.length]))
    onChange([...conditions, newCondition()])
  }

  function remove(index: number) {
    setOpened(previous => new Set([...previous].filter(position => position !== index)
      .map(position => position > index ? position - 1 : position)))
    onChange(conditions.filter((_, position) => position !== index))
  }

  return <fieldset className="workshop-conditions"><legend>{label}</legend>
    {conditions.map((condition, index) => <SettingPanel key={index}
      title={labels.conditions[condition.type]} open={opened.has(index)} invalid={Boolean(previews?.[index]?.error)}
      onToggle={() => setOpened(previous => toggleSetting(previous, index))}
      onRemove={() => remove(index)} removeLabel={labels.removeCondition}>
      <div className="workshop-setting__inputs">
        <SelectField label={label} value={condition.type} options={WORKSHOP_CONDITIONS} names={labels.conditions}
          onChange={type => change(index, { ...newCondition(type), side: condition.side, min: condition.min, template: condition.template })} />
        <SelectField label={labels.side} value={condition.side ?? EFFECT_SIDE.FRIENDLY} options={Object.values(EFFECT_SIDE)} names={labels.sides}
          onChange={side => change(index, { ...condition, side })} />
        {(condition.type === CONDITION.UNIT_COUNT || condition.type === CONDITION.HAND_CARD) && <SelectField label={labels.params.filterTag}
          value={condition.filter?.tag ?? ''} options={['', ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), '': labels.any }}
          onChange={tag => change(index, { ...condition, filter: { ...condition.filter, tag: tag || undefined } })} />}
        {condition.type === CONDITION.UNIT_COUNT && <label className="workshop-effects__optional"><input type="checkbox"
          checked={condition.filter?.inFormation ?? false} onChange={e => change(index, { ...condition,
            filter: { ...condition.filter, inFormation: e.currentTarget.checked || undefined } })} />{labels.params.unitsInFormation}</label>}
        {condition.type === CONDITION.HERO_STATUS && <SelectField label={labels.status} value={condition.status} options={WORKSHOP_STATUSES}
          names={keywordNames(text)} onChange={status => change(index, { ...condition, status })} />}
        {condition.type === CONDITION.PLAYER_FACTION && <SelectField label={text.catalog.faction} value={condition.faction} options={FACTION_ORDER}
          names={text.catalog.factions} onChange={faction => change(index, { ...condition, faction })} />}
        {condition.type === CONDITION.PROJECT_STARTED && <SelectField label={labels.card} value={condition.cardId}
          options={cards.filter(card => card.project).map(card => card.id)} names={Object.fromEntries(Object.entries(text.cards).map(([id, card]) => [id, card.name]))}
          onChange={cardId => change(index, { ...condition, cardId })} />}
        {condition.type === CONDITION.GAME_STAT && <label>{labels.stat}<select value={condition.stat}
          onChange={event => change(index, { ...condition, stat: event.currentTarget.value })}>
          {WORKSHOP_STATS.map(stat => <option key={stat} value={stat}>{statLabel(text, stat)}</option>)}
        </select></label>}
        <label>{labels.compare}<select value={Number(Boolean(condition.not))}
          onChange={event => change(index, { ...condition, not: Boolean(Number(event.currentTarget.value)) })}>
          <option value={0}>{condition.max === undefined ? labels.atLeast : labels.withinRange}</option>
          <option value={1}>{condition.max === undefined ? labels.below : labels.outsideRange}</option>
        </select></label>
        <label>{labels.minimum}<input type="number" min={DEFAULT_CONDITION_MINIMUM} max={condition.max ?? Number.MAX_SAFE_INTEGER}
          value={condition.min ?? DEFAULT_CONDITION_MINIMUM}
          onChange={event => {
            const value = Math.trunc(event.currentTarget.valueAsNumber) || DEFAULT_CONDITION_MINIMUM

            change(index, { ...condition, min: Math.min(condition.max ?? Number.MAX_SAFE_INTEGER, Math.max(DEFAULT_CONDITION_MINIMUM, value)) })
          }} /></label>
        <ConditionParameters condition={condition} text={text} onChange={next => change(index, next)} />
      </div>
      {previews?.[index] && <DescriptionField label={labels.conditionDescription} source={conditionTemplate(condition, text)}
        edited={condition.template !== undefined} preview={previews[index]} text={text}
        onChange={template => change(index, { ...condition, template })} />}
    </SettingPanel>)}
    <button type="button" onClick={add}>{labels.addCondition}</button>
  </fieldset>
}
