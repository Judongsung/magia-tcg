import { removeSubEffect } from '../../../workshop/effects/resultLinks.ts'
import { ResultReferenceFields } from './ResultReferenceFields.tsx'
import { ValueModifierFields } from './ValueModifierFields.tsx'
import { GRANTABLE_TAGS } from '../../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { HERO_EFFECT_SPECS } from '../../../workshop/effects/effectSpecs.ts'
import { OPTION_NUMBER_PLACEHOLDER } from '../../../constants/workshop.ts'
import { CARD_ZONE, COST_OPERATION, CREATED_CARD_SOURCE, DEFAULT_UNIT_STAT_COMPARISON, UNIT_STAT, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TARGET_PREFIX, TURN_REACTION_TRIGGERS } from '../../../constants/cards/effects.ts'
import { cardBuffZone, supportsMultipleTargets } from '../../../game/cards/effectSpecs.ts'
import { OptionalNumber } from './SettingPanel.tsx'
import { EFFECT_FIELD, availableEffectTypes, availableTargets, EFFECT_SPECS, RULE_PARAM, SECONDARY_TARGETS, WORKSHOP_STATUSES, WORKSHOP_ZONES, nestedEffectTrigger, numericMinimum, referenceCards, sourceZones } from '../../../workshop/effects/effectSpecs.ts'
import { nestedRule, newOption, searchCardReferences, searchCardSelection } from '../../../workshop/effects/effectDraft.ts'
import { useContext } from 'react'
import { WorkshopCardReferences } from './cardReferences.ts'
import type { CardDefinition, CardEffect } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { ConditionFields } from './ConditionFields.tsx'
import { RepeatFields } from './RepeatFields.tsx'
import { RuleModifiers } from './RuleModifiers.tsx'
import { RuleCardList, RuleChecklist } from './RuleSelectionFields.tsx'

interface RuleProps {
  sources?: CardEffect[]
  cardType?: CardDefinition['type']
  trigger?: string
  specs?: typeof EFFECT_SPECS
  rule: CardEffect
  text: GameText
  onChange: (changes: Partial<CardEffect>) => void
}

function SubEffects({ effects, text, branch, specs, onChange, trigger, cardType, optional = false }: {
  cardType?: CardDefinition['type']
  trigger?: string
  optional?: boolean
  specs: typeof EFFECT_SPECS; effects: CardEffect[]; text: GameText; branch: boolean; onChange: (effects: CardEffect[]) => void
}) {
  const labels = text.workshopEffects

  function replace(index: number, rule: CardEffect) {
    onChange(effects.map((item, position) => position === index ? rule : item))
  }

  return <div className="workshop-sub-effects">
    {effects.map((effect, index) => {
      const spec = specs[effect.type] ?? EFFECT_SPECS[effect.type]
      const allowed = availableTargets(spec?.targets ?? [], trigger, cardType)
      const targets = branch && allowed.length ? [...allowed, EFFECT_TARGET.BRANCH_TARGET] : allowed
      const patch = (changes: Partial<CardEffect>) => replace(index, { ...effect, ...changes })

      return <fieldset key={index}><legend>{index + 1}. {labels.names[effect.type]}</legend>
        <label>{labels.effect}<select value={effect.type} onChange={event => replace(index, nestedRule(event.currentTarget.value))}>
          {!specs[effect.type] && <option value={effect.type}>{labels.names[effect.type] ?? effect.type}</option>}
          {availableEffectTypes(specs, trigger, effect.type, cardType).map(id => <option key={id} value={id}>{labels.names[id]}</option>)}
        </select></label>
        {!!targets.length && <label>{labels.target}<select value={effect.target ?? spec?.defaultTarget} onChange={event => {
          const target = event.currentTarget.value

          patch({ target, selection: undefined, optionalTarget: undefined, distinctSecondaryTarget: undefined, targetKey: target.startsWith(TARGET_PREFIX.CHOSEN) ? crypto.randomUUID() : undefined,
            ...(effect.type === EFFECT.BUFF && cardBuffZone(target) && { duration: undefined }) })
        }}>
          {effect.target && !targets.includes(effect.target) && <option value={effect.target}>{labels.targets[effect.target] ?? effect.target}</option>}
          {targets.map(id => <option key={id} value={id}>{labels.targets[id]}</option>)}</select></label>}
        <RuleParameters sources={effects.slice(0, index)} cardType={cardType} trigger={trigger} specs={specs} rule={effect} text={text} onChange={patch} />
        <ConditionFields label={labels.condition} conditions={effect.conditions} text={text} onChange={conditions => patch({ conditions })} />
        <button type="button" disabled={!optional && effects.length === 1}
          onClick={() => onChange(removeSubEffect(effects, index))}>{labels.remove}</button>
      </fieldset>
    })}
    <button type="button" onClick={() => onChange([...effects, nestedRule(EFFECT.DRAW)])}>{labels.add}</button>
  </div>
}

export function RuleParameters({ sources = [], rule, text, cardType, trigger = rule.trigger, specs = EFFECT_SPECS, onChange }: RuleProps) {
  const labels = text.workshopEffects
  const spec = specs[rule.type] ?? EFFECT_SPECS[rule.type]
  const params = spec?.params ?? []
  const cards = useContext(WorkshopCardReferences)
  const search = rule.type === EFFECT.SEARCH_CARD
  const canSkipTarget = rule.target?.startsWith(TARGET_PREFIX.CHOSEN) || rule.type === EFFECT.SUMMON || search
    || Boolean(rule.target && (rule.turnLimit || rule.optionalTarget !== undefined))
  const cardSource = params.includes(RULE_PARAM.CARD_SOURCE)
  const copiesSource = cardSource && rule.cardSource === CREATED_CARD_SOURCE.SELF
  const cardName = (id: string) => text.cards[id]?.name ?? id
  const zoneName = (id: string) => labels.zones[id]
  const keywordName = (id: string) => text.keywords[id]?.name ?? text.cardFrame.tags[id] ?? id

  const secondaryTargets = params.includes(RULE_PARAM.SECONDARY)
    ? availableTargets(SECONDARY_TARGETS, trigger, cardType).filter(id => specs[EFFECT.BUFF].targets.includes(id)) : []
  const comparison = rule.comparison ?? DEFAULT_UNIT_STAT_COMPARISON

  function select<T extends string>(label: string, value: string | undefined, ids: readonly T[], name: (id: T) => string, update: (id: T) => void) {
    return <label>{label}<select value={value} onChange={event => update(ids[event.currentTarget.selectedIndex])}>
      {ids.map(id => <option key={id} value={id}>{name(id)}</option>)}
    </select></label>
  }

  if (!spec) return null

  return <>
    {rule.type === EFFECT.REPEAT && <RepeatFields rule={rule} text={text} onChange={onChange} />}
    {supportsMultipleTargets(rule) && <label className="workshop-effects__optional">
      <input type="checkbox" checked={Boolean(rule.selection)} onChange={event =>
        onChange({ selection: event.currentTarget.checked ? { min: 1 } : undefined, targetKey: undefined })} />
      {labels.params.multipleTargets}
    </label>}
    {rule.selection && <>
      <label>{labels.params.minimumTargets}<input type="number" min={0} value={rule.selection.min} onChange={event => {
        const min = Math.max(0, Math.trunc(event.currentTarget.valueAsNumber) || 0)
        const max = rule.selection?.max

        onChange({ selection: { min, max: max === undefined ? undefined : Math.max(min, max) } })
      }} /></label>
      <OptionalNumber label={labels.params.maximumTargets} value={rule.selection.max} min={Math.max(1, rule.selection.min)}
        onChange={max => onChange({ selection: { min: rule.selection!.min, max } })} />
    </>}
    {canSkipTarget && <label className="workshop-effects__optional">
      <input type="checkbox" checked={rule.optionalTarget ?? false} onChange={event => onChange({ optionalTarget: event.currentTarget.checked })} />
      {labels.optionalTarget}
    </label>}
    {params.includes(RULE_PARAM.COMPARISON) && <>
      {select(labels.params.sourceStat, comparison.source, Object.values(UNIT_STAT), id => text.cardFrame[id],
        source => onChange({ comparison: { ...comparison, source } }))}
      {select(labels.params.targetStat, comparison.target, Object.values(UNIT_STAT), id => text.cardFrame[id],
        target => onChange({ comparison: { ...comparison, target } }))}
    </>}
    {rule.modifier && <ValueModifierFields modifier={rule.modifier} text={text} onChange={modifier => onChange({ modifier })} />}
    {cardSource && cardType !== undefined && select(labels.params.cardSource, rule.cardSource, Object.values(CREATED_CARD_SOURCE),
      id => labels.params[id], id => {
        const self = id === CREATED_CARD_SOURCE.SELF

        onChange({ cardSource: self ? CREATED_CARD_SOURCE.SELF : CREATED_CARD_SOURCE.SPECIFIED,
          cardId: self ? undefined : cards[0]?.id })
      })}
    {spec.referencesCard && !search && !copiesSource && <label>{labels.card}<select value={rule.cardId ?? ''} onChange={event => onChange({ cardId: event.currentTarget.value || undefined })}>
      {referenceCards(rule.type, cards).map(card => <option key={card.id} value={card.id}>{cardName(card.id)}</option>)}
    </select></label>}
    {search && <RuleCardList label={labels.searchCards} ids={searchCardReferences(rule)} availableIds={cards.map(card => card.id)}
      cardName={cardName} text={text} onChange={ids => onChange(searchCardSelection(ids))} />}
    {params.includes(RULE_PARAM.TO_CARD) && select(labels.params.toCardId, rule.toCardId, cards.map(card => card.id), cardName, toCardId => onChange({ toCardId }))}
    {params.includes(RULE_PARAM.CARDS) && <RuleCardList label={labels.params.cardIds} ids={rule.cardIds ?? []} availableIds={cards.map(card => card.id)}
      cardName={cardName} text={text} onChange={cardIds => onChange({ cardIds })} required />}
    {params.includes(RULE_PARAM.ZONE) && select(labels.zone, rule.zone, WORKSHOP_ZONES, zoneName, zone => onChange({ zone, discardAtTurnEnd: undefined }))}
    {params.includes(RULE_PARAM.TO) && select(labels.params.to, rule.to, Object.values(CARD_ZONE), zoneName, to => onChange({ to, summonTransform: undefined, discardAtTurnEnd: undefined }))}
    {params.includes(RULE_PARAM.FROM_ZONES) && <RuleChecklist label={labels.params.fromZones}
      values={rule.fromZones ?? []} available={sourceZones(rule.type)} name={zoneName}
      orderLabel={search && !rule.combineSearchZones ? labels.searchZoneOrder : undefined} onChange={fromZones => onChange({ fromZones })} />}
    {params.includes(RULE_PARAM.SIDE) && select(labels.side, rule.side ?? EFFECT_SIDE.FRIENDLY, Object.values(EFFECT_SIDE), id => labels.sides[id], side => onChange({ side }))}
    {params.includes(RULE_PARAM.COST_OPERATION) && select(labels.params[RULE_PARAM.COST_OPERATION], rule.operation ?? COST_OPERATION.SET,
      Object.values(COST_OPERATION), id => labels.params[id], operation => onChange({
        operation, amount: operation === COST_OPERATION.SET ? Math.max(0, rule.amount ?? 0) : rule.amount,
      }))}
    {params.includes(RULE_PARAM.STATUS) && select(labels.status, rule.status, WORKSHOP_STATUSES, keywordName, status => onChange({ status }))}
    {params.includes(RULE_PARAM.TAG) && select(labels.params.tag, rule.tag, GRANTABLE_TAGS, keywordName, tag => onChange({ tag }))}
    {params.includes(RULE_PARAM.TAG_POOL) && <RuleChecklist label={labels.params.tagPool} values={rule.tagPool ?? []}
      available={GRANTABLE_TAGS} name={keywordName} onChange={tagPool => onChange({ tagPool })} />}
    {params.includes(RULE_PARAM.REACTION_TRIGGER) && select(labels.params[RULE_PARAM.REACTION_TRIGGER], rule.reactionTrigger,
      TURN_REACTION_TRIGGERS, id => labels.triggers[id], id => onChange({ reactionTrigger: TURN_REACTION_TRIGGERS.find(trigger => trigger === id) }))}
    {!rule.selection && secondaryTargets.length > 0 && select(labels.params.secondaryTarget, rule.secondaryTarget ?? '',
      spec.optionalSecondary ? ['', ...secondaryTargets] : secondaryTargets, id => id ? labels.targets[id] : labels.any,
      secondaryTarget => onChange({
        secondaryTarget: secondaryTarget || undefined,
        secondaryTargetKey: secondaryTarget.startsWith(TARGET_PREFIX.CHOSEN) ? crypto.randomUUID() : undefined,
        optionalSecondaryTarget: undefined, distinctSecondaryTarget: undefined,
      }))}
    {rule.secondaryTarget?.startsWith(TARGET_PREFIX.CHOSEN) && <>
      <label className="workshop-effects__optional">
        <input type="checkbox" checked={rule.optionalSecondaryTarget ?? false}
          onChange={event => onChange({ optionalSecondaryTarget: event.currentTarget.checked })} />
        {labels.params.optionalSecondaryTarget}
      </label>
      {spec.optionalSecondary && rule.target?.startsWith(TARGET_PREFIX.CHOSEN) && <label className="workshop-effects__optional">
        <input type="checkbox" checked={rule.distinctSecondaryTarget ?? false}
          onChange={event => onChange({ distinctSecondaryTarget: event.currentTarget.checked })} />
        {labels.params.distinctSecondaryTarget}
      </label>}
    </>}
    {spec.numbers.filter(field => !Object.hasOwn(rule.resultRefs ?? {}, field) && !(rule.amountPerFriendlyUnit && field === EFFECT_FIELD.AMOUNT)).map(field => {
      const minimum = numericMinimum(field, rule)

      return <label key={field}>{labels.fields[field]}<input type="number" min={minimum} max={spec.maxCount} value={rule[field] ?? spec.numberDefaults?.[field] ?? ''}
        onChange={event => {
          const value = Math.trunc(event.currentTarget.valueAsNumber) || 0
          const maximum = spec.maxCount ?? Number.MAX_SAFE_INTEGER

          onChange({ [field]: Math.min(maximum, Math.max(minimum ?? Number.MIN_SAFE_INTEGER, value)) })
        }} /></label>
    })}
    {(rule.effects || spec.optionalEffects) && <div className="card-workshop__wide workshop-sub-effects">
      <SubEffects cardType={cardType} trigger={nestedEffectTrigger(rule, trigger)} specs={specs} effects={rule.effects ?? []}
        text={text} branch={false} optional={spec.optionalEffects} onChange={effects => onChange({ effects: effects.length ? effects : undefined })} />
    </div>}
    {rule.options && <div className="card-workshop__wide workshop-sub-effects">
      {rule.options.map((option, index) => {
        const options = rule.options!
        const label = labels.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1))
        const change = (patch: Partial<typeof option>) => onChange({ options: options.map(item => item === option ? { ...item, ...patch } : item) })

        return <fieldset key={option.id}><legend>{label}</legend>
          {rule.type === EFFECT.CHOOSE_ONE && <label>{labels.optionName}<input value={String(option.name ?? label)}
            onChange={event => change({ name: event.currentTarget.value })} /></label>}
          {rule.type === EFFECT.CHOOSE_ONE && <ConditionFields label={labels.condition} conditions={option.conditions} text={text} onChange={conditions => change({ conditions })} />}
          <SubEffects cardType={cardType} trigger={trigger} specs={specs} effects={option.effects} text={text} branch={false} onChange={effects => change({ effects })} />
          <button type="button" disabled={options.length === 1} onClick={() => onChange({ options: options.filter(item => item !== option) })}>{labels.removeOption}</button>
        </fieldset>
      })}
      <button type="button" onClick={() => onChange({ options: [...rule.options!, newOption()] })}>{labels.addOption}</button>
    </div>}
    {rule.branches?.map((branch, index) => <fieldset className="card-workshop__wide" key={index}>
      <legend>{labels.branches[String(branch.kind)]}</legend>
      <SubEffects cardType={cardType} trigger={trigger} specs={specs} effects={branch.effects} text={text} branch onChange={effects => onChange({
        branches: rule.branches!.map(item => item === branch ? { ...item, effects } : item),
      })} />
    </fieldset>)}
    <ResultReferenceFields sources={sources} rule={rule} text={text} onChange={onChange} />
    <RuleModifiers rule={rule} text={text} onChange={onChange} unitSource={cardType === CARD_TYPES.UNIT && specs !== HERO_EFFECT_SPECS} />
  </>
}
