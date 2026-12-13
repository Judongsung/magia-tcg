import { remapResults } from '../../../workshop/effects/resultLinks.ts'
import { AuraFields } from './AuraFields.tsx'
import { canRequireTarget } from '../../../game/cards/validateEffect.ts'
import { keywordNames, toggleSetting } from './settingFields.ts'
import { ConditionFields } from './ConditionFields.tsx'
import { DescriptionField, SelectField, SettingPanel } from './SettingPanel.tsx'
import { ValueModifierFields } from './ValueModifierFields.tsx'
import { newValueModifier } from '../../../game/cards/valueModifier.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { ABILITY_KIND, CONTINUOUS_EFFECT, CONTINUOUS_EFFECT_IDS, MIN_CONTINUOUS_AMOUNT, OPTION_NUMBER_PLACEHOLDER } from '../../../constants/workshop.ts'
import { boardEventFor, boardEventsFor, isBoardEvent } from '../../../game/battle/boardEvents.ts'
import { effectRows, createAbility, hasContinuousEffect, hasEffectRule, type AbilityKind, type DraftAbility, type TriggeredAbility, type SubscriptionAbility } from '../../../workshop/effects/abilities.ts'
import { DRAFT_CARD_TYPES, supportsAbility } from '../../../workshop/cardDraft.ts'
import { RuleParameters } from './RuleParameters.tsx'
import { CARD_ZONE, EFFECT, EFFECT_SIDE, EFFECT_TARGET, TARGET_PREFIX, TRIGGER } from '../../../constants/cards/effects.ts'
import { cardBuffZone } from '../../../game/cards/effectSpecs.ts'
import { BATTLE_RULES, COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import {
  availableEffectTypes, availableTargets, availableTriggers, WORKSHOP_TAGS, EFFECT_SPECS, HERO_EFFECT_SPECS,
} from '../../../workshop/effects/effectSpecs.ts'
import { newRule, type DraftEffect } from '../../../workshop/effects/effectDraft.ts'
import { abilityTemplate, type draftPreview } from '../../../workshop/effects/effectCopy.ts'
import { useItemReorder } from '../../shared/useItemReorder.ts'

const POSITION_NUMBERS = ['attack', 'adjacentReduction'] as const
const POSITION_TAGS = ['tag', 'afterAttackTag'] as const
const ALWAYS_ACTIVE = 'always'

export function EffectTriggerField({ trigger, options, text, onChange }: {
  trigger?: string; options: readonly string[]; text: GameText; onChange: (trigger: string) => void
}) {
  const labels = text.workshopEffects
  const triggers = trigger && !options.includes(trigger) ? [trigger, ...options] : options

  return <SelectField label={labels.trigger} value={trigger} options={triggers} names={labels.triggers} onChange={onChange} />
}

interface AbilityFieldsProps {
  heroPower?: boolean
  previews?: ReturnType<typeof draftPreview>['rows']
  rows: DraftAbility[]
  cardType: CardDefinition['type']
  text: GameText
  onChange: (rows: DraftAbility[]) => void
}

export function AbilityFields({ rows, previews, cardType, text, onChange, heroPower }: AbilityFieldsProps) {
  const labels = text.workshopEffects
  const boardEvents = boardEventsFor(cardType)
  const [opened, setOpened] = useState<Set<string>>(() => new Set())
  const [choosing, setChoosing] = useState(false)
  const reorder = useItemReorder((from, to) => {
    const moved = rows.find(row => row.id === from)
    const destination = rows.findIndex(row => row.id === to)

    if (!moved || destination < 0) return

    const next = rows.filter(row => row !== moved)

    next.splice(destination, 0, moved)
    onChange(remapResults(rows, next, heroPower))
  }, true)
  const list = useRef<HTMLDivElement>(null)
  const added = useRef<string>(null)

  useLayoutEffect(() => {
    if (!added.current) return

    const row = list.current?.lastElementChild

    if (row instanceof HTMLElement && row.dataset.reorderId === added.current) row.scrollIntoView({ block: 'nearest' })
    added.current = null
  }, [rows])

  function update(next: DraftAbility) {
    onChange(remapResults(rows, rows.map(row => row.id === next.id ? next : row), heroPower))
  }

  function add(kind: AbilityKind) {
    const id = crypto.randomUUID()

    added.current = id
    setOpened(previous => new Set([...previous, id]))
    setChoosing(false)
    onChange([...rows, createAbility[kind](id)])
  }

  function remove(id: string) {
    setOpened(previous => new Set([...previous].filter(openId => openId !== id)))
    onChange(remapResults(rows, rows.filter(row => row.id !== id), heroPower))
  }

  return <section className="card-workshop__wide workshop-effects">
    {rows.length > 0 && <div className="workshop-effects__list" ref={list} {...reorder.bindings}>
      {rows.map((row, index) => {
        const preview = previews?.[index]
        const name = hasEffectRule(row) ? labels.names[row.rule.type]
          : row.kind === ABILITY_KIND.CONTINUOUS && row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER ? labels.continuousEffects[row.effect].name
          : row.kind === ABILITY_KIND.CONTINUOUS ? `${labels.sides[row.side]} ${text.cardFrame.types[row.type]} ${labels.continuousEffects[row.effect].name} ${row.amount}`
          : row.kind === ABILITY_KIND.AURA || row.kind === ABILITY_KIND.POSITION ? labels.kinds[row.kind] : text.keywords.exileOnDeath.name

        return <SettingPanel key={row.id} title={`${index + 1}. ${name}`} open={opened.has(row.id)}
          invalid={Boolean(preview?.error || preview?.conditions.some(condition => condition.error))}
          onToggle={() => setOpened(previous => toggleSetting(previous, row.id))}
          onRemove={() => remove(row.id)} removeLabel={labels.remove}
          drag={{ id: row.id, label: labels.reorder, target: row.id === reorder.targetId }}>
          {row.kind === ABILITY_KIND.CONTINUOUS && boardEvents.length > 0 && <SelectField label={labels.activationCondition}
            value={hasEffectRule(row) ? boardEventFor(row.rule.trigger) : ALWAYS_ACTIVE}
            options={[ALWAYS_ACTIVE, ...boardEvents]} names={{ ...labels.triggers, [ALWAYS_ACTIVE]: heroPower ? text.workshop.heroAlways : labels.alwaysActive }} onChange={trigger => {
              if (trigger === ALWAYS_ACTIVE) update(createAbility.continuous(row.id))
              else if (hasEffectRule(row)) update({ ...row, rule: { ...row.rule, trigger, activeZone: undefined,
                target: row.rule.type === EFFECT.BUFF && row.rule.target === EFFECT_TARGET.SELF_CARD ? EFFECT_TARGET.SELF : row.rule.target,
                playedCardType: undefined, targetKey: row.rule.targetKey && crypto.randomUUID() } })
              else update({ id: row.id, kind: ABILITY_KIND.CONTINUOUS, rule: newRule(EFFECT.DAMAGE, trigger) })
            }} />}
          {hasEffectRule(row) && <TriggeredFields heroPower={heroPower} row={row} rows={rows} index={index} cardType={cardType}
            text={text} preview={preview} onRowsChange={onChange} onChange={rule => update({ ...row, rule })} />}
          {!supportsAbility(cardType, row.kind) && <p>{labels.unitOnly}</p>}
          {hasContinuousEffect(row) && <div className="workshop-setting__inputs">
            <label>{labels.effect}<select value={row.effect} onChange={event => {
              const effect = CONTINUOUS_EFFECT_IDS.find(id => id === event.currentTarget.value)

              if (effect === CONTINUOUS_EFFECT.VALUE_MODIFIER) {
                update({ id: row.id, kind: row.kind, effect, modifier: newValueModifier() })
              } else if (effect) {
                const cost = row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER ? createAbility.continuous(row.id) : row

                update({ ...cost, effect })
              }
            }}>
              {CONTINUOUS_EFFECT_IDS.map(id => <option key={id} value={id}>{labels.continuousEffects[id].name}</option>)}
            </select></label>
            {row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER
              ? <ValueModifierFields modifier={row.modifier} text={text} onChange={modifier => update({ ...row, modifier })} />
              : <>
                <SelectField label={labels.side} value={row.side} options={Object.values(EFFECT_SIDE)} names={labels.sides}
                  onChange={side => update({ ...row, side: side as typeof row.side })} />
                <SelectField label={text.workshop.cardType} value={row.type} options={DRAFT_CARD_TYPES} names={text.cardFrame.types}
                  onChange={type => update({ ...row, type: type as typeof row.type })} />
                <label>{labels.amount}<input type="number" min={MIN_CONTINUOUS_AMOUNT} value={row.amount} onChange={event => {
                  const amount = Math.min(Number.MAX_SAFE_INTEGER, Math.max(MIN_CONTINUOUS_AMOUNT, Math.trunc(event.currentTarget.valueAsNumber) || MIN_CONTINUOUS_AMOUNT))

                  update({ ...row, amount })
                }} /></label>
              </>}
          </div>}
          {row.kind === ABILITY_KIND.POSITION && <div className="workshop-setting__inputs">
            <label>{labels.params.slot}<select value={row.bonus.slot} onChange={e => update({ ...row, bonus: { ...row.bonus, slot: Number(e.target.value) } })}>
              {Array.from({ length: BATTLE_RULES.BOARD_SLOTS }, (_, index) => <option key={index}>{index + 1}</option>)}
            </select></label>
            {POSITION_NUMBERS.map(key => <label key={key}>{labels.params[key]}<input type="number" min={0} value={row.bonus[key] ?? 0}
              onChange={e => update({ ...row, bonus: { ...row.bonus, [key]: Math.max(0, Math.trunc(e.target.valueAsNumber) || 0) } })} /></label>)}
            {POSITION_TAGS.map(key => <SelectField key={key} label={labels.params[key]}
              options={['', ...Object.values(COMBAT_TAGS)]} names={{ ...keywordNames(text), '': labels.defaultValue }} value={row.bonus[key] ?? ''}
              onChange={tag => update({ ...row, bonus: { ...row.bonus, [key]: tag || undefined } })} />)}
          </div>}
          {row.kind === ABILITY_KIND.AURA && <>
            <AuraFields row={row} text={text} onChange={changes => update({ ...row, ...changes })} />
            <ConditionFields label={labels.condition} conditions={row.conditions} previews={preview?.conditions}
              text={text} onChange={conditions => update({ ...row, conditions })} />
          </>}
          {row.kind === ABILITY_KIND.REPLACEMENT && <span>{text.keywords.exileOnDeath.name}</span>}
          {preview && <DescriptionField label={labels.effectDescription} source={abilityTemplate(row, text)}
            edited={row.template !== undefined} preview={preview} text={text}
            onChange={template => update({ ...row, template })} />}
        </SettingPanel>
      })}
    </div>}
    <button type="button" className="menu-button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{labels.addAbility}</button>
    {choosing && <div className="workshop-setting__inputs">
      {Object.values(ABILITY_KIND).filter(kind => !heroPower || (kind !== ABILITY_KIND.REPLACEMENT && kind !== ABILITY_KIND.AURA && kind !== ABILITY_KIND.POSITION)).map(kind => <button type="button" key={kind} onClick={() => add(kind)}
        disabled={!supportsAbility(cardType, kind)
          || (kind === ABILITY_KIND.REPLACEMENT && rows.some(row => row.kind === kind))}>{labels.kinds[kind]}</button>)}
    </div>}
  </section>
}

function TriggeredFields({ heroPower, row, rows, index, cardType, text, preview, onRowsChange, onChange }: {
  heroPower?: boolean
  row: TriggeredAbility | SubscriptionAbility; rows: DraftAbility[]; index: number; cardType: CardDefinition['type']; text: GameText
  onRowsChange: AbilityFieldsProps['onChange']
  preview?: NonNullable<AbilityFieldsProps['previews']>[number]; onChange: (rule: DraftEffect['rule']) => void
}) {
  const { rule } = row
  const labels = text.workshopEffects
  const specs = heroPower ? HERO_EFFECT_SPECS : EFFECT_SPECS
  const spec = specs[rule.type] ?? EFFECT_SPECS[rule.type]
  const sources = rows.slice(0, index).filter(hasEffectRule).filter(other => canRequireTarget(other.rule, rule))
  const previous = sources.filter(other => other.rule.target === rule.target)
  const shared = previous.find(other => other.rule.targetKey && other.rule.targetKey === rule.targetKey)
  const required = sources.find(other => other.rule.targetKey && other.rule.targetKey === rule.requiresTargetKey)
  const changeRule = (changes: Partial<DraftEffect['rule']>) => onChange({ ...rule, ...changes })

  function linkTarget(sourceId: string, dependency: boolean) {
    const source = sources.find(other => other.id === sourceId)
    const key = source?.rule.targetKey ?? crypto.randomUUID()
    const changes = dependency ? { requiresTargetKey: source ? key : undefined } : { targetKey: key }

    onRowsChange(rows.map(item => {
      if (item === source) return { ...source, rule: { ...source.rule, targetKey: key } }
      if (item === row) return { ...row, rule: { ...rule, ...changes } }

      return item
    }))
  }

  return <>
    <div className="workshop-setting__inputs">
      {!heroPower && row.kind === ABILITY_KIND.TRIGGERED && <EffectTriggerField trigger={rule.trigger}
        options={availableTriggers(cardType).filter(trigger => !isBoardEvent(trigger))} text={text}
        onChange={trigger => changeRule((!spec || availableTargets(spec.targets, trigger, cardType).includes(rule.target ?? spec.targets[0]))
          ? { trigger } : { trigger, selection: undefined, target: spec.targets[0], targetKey: spec.targets[0]?.startsWith(TARGET_PREFIX.CHOSEN) ? crypto.randomUUID() : undefined })} />}
      {!heroPower && rule.trigger === TRIGGER.FRIENDLY_UNIT_DEATH && <SelectField label={labels.activeZone}
        value={rule.activeZone ?? CARD_ZONE.BOARD} options={[CARD_ZONE.BOARD, CARD_ZONE.HAND]} names={labels.zones}
        onChange={value => {
          const hand = value === CARD_ZONE.HAND
          const selfBuff = rule.type === EFFECT.BUFF && (rule.target === EFFECT_TARGET.SELF || rule.target === EFFECT_TARGET.SELF_CARD)

          changeRule({ activeZone: hand ? CARD_ZONE.HAND : CARD_ZONE.BOARD,
            ...(selfBuff && { target: hand ? EFFECT_TARGET.SELF_CARD : EFFECT_TARGET.SELF, duration: undefined }) })
        }} />}
      {!heroPower && (rule.trigger === TRIGGER.FRIENDLY_UNIT_ATTACK || rule.trigger === TRIGGER.TURN_END) && <label className="workshop-effects__optional">
        <input type="checkbox" checked={rule.sourceInFormation ?? false} onChange={e => changeRule({ sourceInFormation: e.currentTarget.checked || undefined })} />
        {labels.params.sourceInFormation}
      </label>}
      {rule.trigger === TRIGGER.FRIENDLY_UNIT_ATTACK && <>
        <SelectField label={labels.params.attackerTag} options={['', ...WORKSHOP_TAGS]} names={{ ...keywordNames(text), '': labels.any }}
          value={rule.eventFilter?.tag ?? ''} onChange={tag => changeRule({ eventFilter: tag ? { tag } : undefined })} />
        <label>{labels.params.turnLimit}<input type="number" min={1} value={rule.turnLimit?.count ?? ''}
          onChange={e => changeRule({ turnLimit: e.currentTarget.value ? { ...rule.turnLimit, count: Math.max(1, Math.trunc(e.currentTarget.valueAsNumber) || 1) } : undefined })} /></label>
        {rule.turnLimit && <>
          <label>{labels.params.upgradedLimit}<input type="number" min={1} value={rule.turnLimit.upgrade?.count ?? ''}
            onChange={e => changeRule({ turnLimit: { ...rule.turnLimit!, upgrade: e.currentTarget.value
              ? { conditions: rule.turnLimit!.upgrade?.conditions ?? [], count: Math.max(1, Math.trunc(e.currentTarget.valueAsNumber) || 1) } : undefined } })} /></label>
          {rule.turnLimit.upgrade && <ConditionFields label={labels.params.limitCondition} conditions={rule.turnLimit.upgrade.conditions} text={text}
            onChange={conditions => changeRule({ turnLimit: { ...rule.turnLimit!, upgrade: { ...rule.turnLimit!.upgrade!, conditions } } })} />}
        </>}
      </>}
      {boardEventFor(rule.trigger) === TRIGGER.FRIENDLY_CARD_PLAYED && <SelectField label={text.workshop.cardType}
        value={rule.trigger === TRIGGER.FRIENDLY_SPELL_PLAYED ? CARD_TYPES.SPELL : rule.playedCardType ?? ''}
        options={['', ...DRAFT_CARD_TYPES]} names={{ ...text.cardFrame.types, '': labels.any }}
        onChange={value => changeRule({ trigger: TRIGGER.FRIENDLY_CARD_PLAYED, playedCardType: DRAFT_CARD_TYPES.find(type => type === value) })} />}
      <SelectField label={labels.effect} value={rule.type} options={availableEffectTypes(specs, rule.trigger, rule.type, cardType)} names={labels.names}
        onChange={type => onChange({ ...newRule(type, rule.trigger), activeZone: rule.activeZone, playedCardType: rule.playedCardType, conditions: rule.conditions })} />
      {!!spec?.targets.length && <SelectField label={labels.target} value={rule.target ?? spec.defaultTarget} options={availableTargets(spec.targets, rule.trigger, cardType, rule)} names={labels.targets}
        onChange={target => changeRule({ target, selection: undefined, optionalTarget: undefined, distinctSecondaryTarget: undefined, ...(rule.type === EFFECT.BUFF && cardBuffZone(target) && { duration: undefined }),
          targetKey: target.startsWith(TARGET_PREFIX.CHOSEN) ? crypto.randomUUID() : undefined })} />}
      {!rule.selection && rule.target?.startsWith(TARGET_PREFIX.CHOSEN) && previous.length > 0 && <label>{labels.reference}
        <select value={shared?.id ?? ''} onChange={event => linkTarget(event.currentTarget.value, false)}>
          <option value="">{labels.independent}</option>
          {previous.map(other => <option key={other.id} value={other.id}>{labels.reuse.replace(OPTION_NUMBER_PLACEHOLDER, String(rows.indexOf(other) + 1))}</option>)}
        </select></label>}
      {(sources.length > 0 || rule.requiresTargetKey) && <label>{labels.params.requiresTarget}
        <select value={required?.id ?? rule.requiresTargetKey ?? ''} onChange={event => linkTarget(event.currentTarget.value, true)}>
          <option value="">{labels.any}</option>
          {rule.requiresTargetKey && !required && <option disabled value={rule.requiresTargetKey}>{labels.params.missingTarget}</option>}
          {sources.map(other => <option key={other.id} value={other.id}>
            {labels.params.targetChosen.replace(OPTION_NUMBER_PLACEHOLDER, String(rows.indexOf(other) + 1))}
          </option>)}
        </select>
      </label>}
      {spec && <RuleParameters sources={effectRows(rows.slice(0, index), heroPower ? row.kind : undefined).map(item => item.rule)}
        cardType={cardType} specs={specs} rule={rule} text={text} onChange={changeRule} />}
    </div>
    <ConditionFields label={labels.condition} conditions={rule.conditions} previews={preview?.conditions} text={text}
      onChange={conditions => changeRule({ conditions })} />
  </>
}
