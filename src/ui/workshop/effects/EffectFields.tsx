import { ValueModifierFields } from './ValueModifierFields.tsx'
import { newValueModifier } from '../../../game/cards/valueModifier.ts'
import { useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { ABILITY_KIND, CONTINUOUS_EFFECT, CONTINUOUS_EFFECT_IDS, MIN_CONTINUOUS_AMOUNT, OPTION_NUMBER_PLACEHOLDER } from '../../../constants/workshop.ts'
import { BOARD_EVENTS, boardEventFor, isBoardEvent } from '../../../constants/battle/hooks.ts'
import { createAbility, hasContinuousEffect, hasEffectRule, type AbilityKind, type DraftAbility } from '../../../data/workshop/effects/abilities.ts'
import { DRAFT_CARD_TYPES } from '../../../data/workshop/cardDraft.ts'
import { RuleParameters } from './RuleParameters.tsx'
import { CONDITION, DEFAULT_CONDITION_MINIMUM, EFFECT, EFFECT_SIDE, TARGET_PREFIX, TRIGGER } from '../../../constants/cards/effects.ts'
import { BATTLE_RULES, COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { WorkshopCardReferences } from './cardReferences.ts'
import { FACTION_ORDER } from '../../../constants/factions.ts'
import { statLabel } from '../../../locales/battleText.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import {
  availableTargets, availableTriggers, EFFECT_SPECS, HERO_EFFECT_SPECS,
  WORKSHOP_CONDITIONS, WORKSHOP_STATUSES, WORKSHOP_TAGS, WORKSHOP_STATS,
} from '../../../data/workshop/effects/effectSpecs.ts'
import { newCondition, newRule, type DraftCondition, type DraftEffect } from '../../../data/workshop/effects/effectDraft.ts'
import { abilityTemplate, conditionTemplate, type DescriptionPreview, type draftPreview } from '../../../data/workshop/effects/effectCopy.ts'
import { KeywordText } from '../../shared/KeywordText.tsx'
import { useItemReorder } from '../../shared/useItemReorder.ts'

const POSITION_NUMBERS = ['attack', 'adjacentReduction'] as const
const POSITION_TAGS = ['tag', 'afterAttackTag'] as const
const ALWAYS_ACTIVE = 'always'
const CONTINUOUS_CONDITIONS = [ALWAYS_ACTIVE, ...BOARD_EVENTS]

function keywordNames(text: GameText) {
  return { ...text.cardFrame.tags, ...Object.fromEntries(Object.entries(text.keywords).map(([id, keyword]) => [id, keyword.name])) }
}

function SelectField({ label, value, options, names, onChange }: {
  label: string; value?: string; options: readonly string[]; names: Record<string, string>; onChange: (value: string) => void
}) {
  return <label>{label}<select value={value} onChange={event => onChange(event.currentTarget.value)}>
    {options.map(key => <option key={key} value={key}>{names[key] ?? key}</option>)}
  </select></label>
}

interface SettingPanelProps {
  title: string
  open: boolean
  onToggle: () => void
  onRemove: () => void
  removeLabel: string
  children: ReactNode
  invalid?: boolean
  drag?: { id: string; label: string; target: boolean }
}

export function SettingPanel({ title, open, onToggle, onRemove, removeLabel, children, invalid, drag }: SettingPanelProps) {
  const body = useId()

  return <article className="workshop-setting" data-reorder-id={drag?.id} data-drop-target={drag?.target || undefined}
    data-invalid={invalid || undefined}>
    <header className="workshop-setting__header">
      {drag && <span data-reorder-handle title={drag.label} aria-label={drag.label}>⠿</span>}
      <button type="button" className="workshop-setting__toggle" aria-expanded={open} aria-controls={body} onClick={onToggle}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <strong>{title}</strong>
      </button>
      <button type="button" className="workshop-setting__remove" aria-label={removeLabel} onClick={onRemove}>×</button>
    </header>
    <div className="workshop-setting__body" id={body} hidden={!open}>{children}</div>
  </article>
}

export function DescriptionField({ label, source, edited, preview, text, onChange }: {
  label: string; source: string; edited: boolean; preview: DescriptionPreview
  text: GameText; onChange: (source: string | undefined) => void
}) {
  const labels = text.workshopEffects

  return <>
    <label>{label}<textarea rows={2} value={source} onChange={event => onChange(event.currentTarget.value)} /></label>
    {edited && <button type="button" onClick={() => onChange(undefined)}>{labels.reset}</button>}
    {preview.error ? <p role="alert">{labels.invalid} {preview.error}</p> : <output><KeywordText {...preview} /></output>}
  </>
}

function toggleSetting<T>(opened: Set<T>, id: T) {
  const next = new Set(opened)

  if (next.has(id)) next.delete(id)
  else next.add(id)

  return next
}

export function ConditionFields({ label, conditions = [], previews, text, onChange, renderExtraFields }: {
  label: string; conditions?: DraftCondition[]; previews?: DescriptionPreview[]
  text: GameText; onChange: (conditions: DraftCondition[]) => void
  renderExtraFields?: (condition: DraftCondition, onChange: (condition: DraftCondition) => void) => ReactNode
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
        {renderExtraFields?.(condition, next => change(index, next))}
      </div>
      {previews?.[index] && <DescriptionField label={labels.conditionDescription} source={conditionTemplate(condition, text)}
        edited={condition.template !== undefined} preview={previews[index]} text={text}
        onChange={template => change(index, { ...condition, template })} />}
    </SettingPanel>)}
    <button type="button" onClick={add}>{labels.addCondition}</button>
  </fieldset>
}

interface AbilityFieldsProps {
  heroPower?: boolean
  previews: ReturnType<typeof draftPreview>['rows']
  rows: DraftAbility[]
  cardType: CardDefinition['type']
  text: GameText
  onChange: (rows: DraftAbility[]) => void
}

export function AbilityFields({ rows, previews, cardType, text, onChange, heroPower }: AbilityFieldsProps) {
  const labels = text.workshopEffects
  const [opened, setOpened] = useState<Set<string>>(() => new Set())
  const [choosing, setChoosing] = useState(false)
  const reorder = useItemReorder((from, to) => {
    const moved = rows.find(row => row.id === from)
    const destination = rows.findIndex(row => row.id === to)

    if (!moved || destination < 0) return

    const next = rows.filter(row => row !== moved)

    next.splice(destination, 0, moved)
    onChange(next)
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
    onChange(rows.map(row => row.id === next.id ? next : row))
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
    onChange(rows.filter(row => row.id !== id))
  }

  return <section className="card-workshop__wide workshop-effects">
    <button type="button" className="menu-button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>{labels.addAbility}</button>
    {choosing && <div className="workshop-setting__inputs">
      {Object.values(ABILITY_KIND).filter(kind => !heroPower || (kind !== ABILITY_KIND.REPLACEMENT && kind !== ABILITY_KIND.AURA && kind !== ABILITY_KIND.POSITION)).map(kind => <button type="button" key={kind} onClick={() => add(kind)}
        disabled={(kind !== ABILITY_KIND.TRIGGERED && cardType !== CARD_TYPES.UNIT)
          || (kind === ABILITY_KIND.REPLACEMENT && rows.some(row => row.kind === kind))}>{labels.kinds[kind]}</button>)}
    </div>}
    <div className="workshop-effects__list" ref={list} {...reorder.bindings}>
      {rows.map((row, index) => {
        const preview = previews[index]
        const name = hasEffectRule(row) ? labels.names[row.rule.type]
          : row.kind === ABILITY_KIND.CONTINUOUS && row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER ? labels.continuousEffects[row.effect].name
          : row.kind === ABILITY_KIND.CONTINUOUS ? `${labels.sides[row.side]} ${text.cardFrame.types[row.type]} ${labels.continuousEffects[row.effect].name} ${row.amount}`
          : row.kind === ABILITY_KIND.AURA || row.kind === ABILITY_KIND.POSITION ? labels.kinds[row.kind] : text.keywords.exileOnDeath.name

        return <SettingPanel key={row.id} title={`${index + 1}. ${name}`} open={opened.has(row.id)}
          invalid={Boolean(preview.error || preview.conditions.some(condition => condition.error))}
          onToggle={() => setOpened(previous => toggleSetting(previous, row.id))}
          onRemove={() => remove(row.id)} removeLabel={labels.remove}
          drag={{ id: row.id, label: labels.reorder, target: row.id === reorder.targetId }}>
          {row.kind === ABILITY_KIND.CONTINUOUS && <SelectField label={labels.activationCondition}
            value={hasEffectRule(row) ? boardEventFor(row.rule.trigger) : ALWAYS_ACTIVE}
            options={CONTINUOUS_CONDITIONS} names={{ ...labels.triggers, [ALWAYS_ACTIVE]: heroPower ? text.workshop.heroAlways : labels.alwaysActive }} onChange={trigger => {
              if (trigger === ALWAYS_ACTIVE) update(createAbility.continuous(row.id))
              else if (hasEffectRule(row)) update({ ...row, rule: { ...row.rule, trigger, playedCardType: undefined, targetKey: row.rule.targetKey && crypto.randomUUID() } })
              else update({ id: row.id, kind: ABILITY_KIND.CONTINUOUS, rule: newRule(EFFECT.DAMAGE, trigger) })
            }} />}
          {hasEffectRule(row) && <TriggeredFields heroPower={heroPower} row={row} rows={rows} index={index} cardType={cardType}
            text={text} preview={preview} onChange={rule => update({ ...row, rule })} />}
          {row.kind !== ABILITY_KIND.TRIGGERED && cardType !== CARD_TYPES.UNIT && <p>{labels.unitOnly}</p>}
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
            <SelectField label={labels.params.tag} value={row.tag} options={Object.values(COMBAT_TAGS)} names={keywordNames(text)}
              onChange={tag => update({ ...row, tag })} />
            <ConditionFields label={labels.condition} conditions={row.conditions} previews={preview.conditions}
              text={text} onChange={conditions => update({ ...row, conditions })} />
          </>}
          {row.kind === ABILITY_KIND.REPLACEMENT && <span>{text.keywords.exileOnDeath.name}</span>}
          <DescriptionField label={labels.effectDescription} source={abilityTemplate(row, text)}
            edited={row.template !== undefined} preview={preview} text={text}
            onChange={template => update({ ...row, template })} />
        </SettingPanel>
      })}
    </div>
  </section>
}

function TriggeredFields({ heroPower, row, rows, index, cardType, text, preview, onChange }: {
  heroPower?: boolean
  row: DraftEffect & { kind: AbilityKind }; rows: DraftAbility[]; index: number; cardType: CardDefinition['type']; text: GameText
  preview: AbilityFieldsProps['previews'][number]; onChange: (rule: DraftEffect['rule']) => void
}) {
  const { rule } = row
  const labels = text.workshopEffects
  const specs = heroPower ? HERO_EFFECT_SPECS : EFFECT_SPECS
  const spec = specs[rule.type]
  const previous = rows.slice(0, index).filter(hasEffectRule)
    .filter(other => other.rule.targetKey && other.rule.target === rule.target && other.rule.trigger === rule.trigger)
  const shared = previous.find(other => other.rule.targetKey === rule.targetKey)
  const changeRule = (changes: Partial<DraftEffect['rule']>) => onChange({ ...rule, ...changes })

  return <>
    <div className="workshop-setting__inputs">
      {!heroPower && row.kind === ABILITY_KIND.TRIGGERED && <SelectField label={labels.trigger} value={rule.trigger}
        options={availableTriggers(cardType).filter(trigger => !isBoardEvent(trigger))} names={labels.triggers}
        onChange={trigger => changeRule(availableTargets(spec.targets, trigger, cardType).includes(rule.target ?? spec.targets[0])
          ? { trigger } : { trigger, target: spec.targets[0], targetKey: spec.targets[0]?.startsWith(TARGET_PREFIX.CHOSEN) ? crypto.randomUUID() : undefined })} />}
      {boardEventFor(rule.trigger) === TRIGGER.FRIENDLY_CARD_PLAYED && <SelectField label={text.workshop.cardType}
        value={rule.trigger === TRIGGER.FRIENDLY_SPELL_PLAYED ? CARD_TYPES.SPELL : rule.playedCardType ?? ''}
        options={['', ...DRAFT_CARD_TYPES]} names={{ ...text.cardFrame.types, '': labels.any }}
        onChange={value => changeRule({ trigger: TRIGGER.FRIENDLY_CARD_PLAYED, playedCardType: DRAFT_CARD_TYPES.find(type => type === value) })} />}
      <SelectField label={labels.effect} value={rule.type} options={Object.keys(specs)} names={labels.names}
        onChange={type => onChange({ ...newRule(type, rule.trigger), playedCardType: rule.playedCardType, conditions: rule.conditions })} />
      {!!spec.targets.length && <SelectField label={labels.target} value={rule.target} options={availableTargets(spec.targets, rule.trigger, cardType)} names={labels.targets}
        onChange={target => changeRule({ target, optionalTarget: undefined, targetKey: target.startsWith(TARGET_PREFIX.CHOSEN) ? crypto.randomUUID() : undefined })} />}
      {rule.targetKey && <label className="workshop-effects__optional">
        <input type="checkbox" checked={rule.optionalTarget ?? false} onChange={event => changeRule({ optionalTarget: event.currentTarget.checked })} />
        {labels.optionalTarget}
      </label>}
      {rule.targetKey && previous.length > 0 && <label>{labels.reference}
        <select value={shared?.id ?? ''} onChange={event => {
          const source = previous.find(other => other.id === event.currentTarget.value)
          changeRule({ targetKey: source?.rule.targetKey ?? crypto.randomUUID() })
        }}>
          <option value="">{labels.independent}</option>
          {previous.map(other => <option key={other.id} value={other.id}>{labels.reuse.replace(OPTION_NUMBER_PLACEHOLDER, String(rows.indexOf(other) + 1))}</option>)}
        </select></label>}
      <RuleParameters cardType={cardType} specs={specs} rule={rule} text={text} onChange={changeRule} />
    </div>
    <ConditionFields label={labels.condition} conditions={rule.conditions} previews={preview.conditions} text={text}
      onChange={conditions => changeRule({ conditions })} />
  </>
}
