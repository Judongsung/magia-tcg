import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { STAT, UNIQUE_SUMMONS_STAT } from '../../../constants/battle/stats.ts'
import { EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import { STATUS } from '../../../constants/battle/mechanics.ts'
import { WORKSHOP_PROJECT_STATS, WORKSHOP_STATUSES, WORKSHOP_TAGS } from '../../../data/workshop/effects/effectSpecs.ts'
import type { ProjectOptions } from '../../../data/workshop/cardRules.ts'
import { statLabel } from '../../../locales/battleText.ts'
import { ConditionFields } from '../effects/ConditionFields.tsx'
import { FilterCardField } from '../effects/RuleFilterFields.tsx'
import { GrantedTagsField } from '../effects/UnitBonusFields.tsx'
import { OptionalNumber, SelectField } from '../effects/SettingPanel.tsx'
import { keywordNames } from '../effects/settingFields.ts'
import type { CardRuleProps } from './CardRuleFields.tsx'

export function ProjectFields({ draft, text, update }: CardRuleProps) {
  const labels = text.workshopEffects
  const names = labels.params
  const options = draft.projectOptions ?? {}
  const summons = options.uniqueSummons
  const status = summons?.firstPerTurnStatus
  const change = (patch: ProjectOptions) => update({ projectOptions: { ...options, ...patch } })

  return <>
    <label>{labels.stat}<select value={draft.projectStat ?? STAT.SPELLS} onChange={event => {
      const projectStat = event.currentTarget.value
      const unique = projectStat === UNIQUE_SUMMONS_STAT

      update({ projectStat, projectOptions: { ...options, cardId: undefined,
        retroactive: unique ? undefined : options.retroactive, statSide: unique ? undefined : options.statSide,
        uniqueSummons: unique ? { filter: {}, firstPerTurnStatus: { status: STATUS.TECHNOLOGY, stacks: 1 } } : undefined } })
    }}>
      {WORKSHOP_PROJECT_STATS.map(stat => <option key={stat} value={stat}>
        {stat === UNIQUE_SUMMONS_STAT ? names.uniqueSummons : statLabel(text, stat)}
      </option>)}
    </select></label>
    <OptionalNumber label={labels.projectGoal} value={draft.projectGoal ?? 1} onChange={projectGoal => update({ projectGoal })} />
    <details className="card-workshop__wide workshop-setting__details"><summary>{names.projectRules}</summary>
      <div className="workshop-setting__inputs">
        {summons && status ? <>
          <SelectField label={names.filterTag} value={summons.filter.tag ?? ''} options={['', ...WORKSHOP_TAGS]}
            names={{ ...keywordNames(text), '': labels.any }} onChange={tag => change({ uniqueSummons: {
              ...summons, filter: { ...summons.filter, tag: tag || undefined },
            } })} />
          <label className="workshop-effects__optional"><input type="checkbox" checked={summons.filter.inFormation ?? false}
            onChange={event => change({ uniqueSummons: { ...summons, filter: {
              ...summons.filter, inFormation: event.currentTarget.checked || undefined,
            } } })} />{names.unitsInFormation}</label>
          <SelectField label={names.firstPerTurnStatus} value={status.status} options={WORKSHOP_STATUSES} names={keywordNames(text)}
            onChange={id => change({ uniqueSummons: { ...summons, firstPerTurnStatus: { ...status, status: id } } })} />
          <OptionalNumber label={labels.fields.stacks} value={status.stacks} onChange={stacks =>
            change({ uniqueSummons: { ...summons, firstPerTurnStatus: { ...status, stacks: stacks ?? 1 } } })} />
        </> : <>
          <SelectField label={names.statSide} value={options.statSide ?? EFFECT_SIDE.FRIENDLY}
            options={Object.values(EFFECT_SIDE)} names={labels.sides}
            onChange={side => change({ statSide: side === EFFECT_SIDE.ENEMY ? EFFECT_SIDE.ENEMY : undefined })} />
          <label className="workshop-effects__optional"><input type="checkbox" checked={options.retroactive ?? false}
            onChange={event => change({ retroactive: event.currentTarget.checked || undefined })} />{names.retroactive}</label>
          {draft.projectStat === STAT.SUMMONS && <FilterCardField unitsOnly label={names.countSummons} value={options.cardId}
            text={text} onChange={cardId => change({ cardId })} />}
        </>}
        <FilterCardField projectsOnly excludeId={draft.id} label={names.nextProject} value={options.nextProjectId}
          text={text} onChange={nextProjectId => change({ nextProjectId })} />
        <OptionalNumber label={names.boardUnitLimit} max={BATTLE_RULES.BOARD_SLOTS} value={options.boardUnitLimit}
          onChange={boardUnitLimit => change({ boardUnitLimit })} />
        <GrantedTagsField tags={options.grantTagsToFriendlyUnits} text={text}
          onChange={grantTagsToFriendlyUnits => change({ grantTagsToFriendlyUnits })} />
        <div className="card-workshop__wide">
          <ConditionFields label={names.completionConditions} conditions={options.completionConditions} text={text}
            onChange={conditions => change({ completionConditions: conditions.length ? conditions : undefined })} />
        </div>
      </div>
    </details>
  </>
}
