import { AURA_TYPE, CARD_ZONE, COST_OPERATION, EFFECT_SIDE } from '../../constants/cards/effects.ts'
import { isBoardEvent } from '../../constants/battle/hooks.ts'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { ABILITY_KIND, CONTINUOUS_EFFECT, WORKSHOP_AURA_TARGETS, WORKSHOP_AURA_TYPES } from '../../constants/workshop.ts'
import type { CardDefinition, CardEffect, CostModifier } from '../../game/cards/definition.ts'
import type { AbilityText } from '../../locales/types.ts'
import type { CatalogSource } from '../developmentCatalog.ts'
import { DRAFT_CARD_TYPES, draftAuras, draftCostModifiers, draftValueModifiers } from './cardDraft.ts'
import { hasEffectRule, type DraftAbility } from './effects/abilities.ts'

type Aura = NonNullable<CardDefinition['auras']>[number]

export function editableCatalogAura({ type, target, tag, attack, health, reduction, sourceInFormation, includeImmune, filter, conditions, ...extra }: Aura) {
  return WORKSHOP_AURA_TYPES.includes(type) && WORKSHOP_AURA_TARGETS.includes(target)
    && (type !== AURA_TYPE.GRANT_TAG || Boolean(tag))
    && [attack, health, reduction].every(n => n === undefined || Number.isSafeInteger(n))
    && (includeImmune === undefined || typeof includeImmune === 'boolean')
    && (!filter || (Boolean(filter.tag) && Object.keys(filter).length === 1)) && (!sourceInFormation || sourceInFormation === true)
    && (!conditions || conditions.length > 0) && !Object.keys(extra).length
}

function editableCost({ operation, amount, filter, side: owner, ...extra }: CostModifier) {
  const { type: cardType, ...otherFilters } = filter ?? {}
  const type = DRAFT_CARD_TYPES.find(value => value === cardType)
  const side = Object.values(EFFECT_SIDE).find(value => value === owner)

  if (!type || !side || typeof amount !== 'number' || !amount || operation !== COST_OPERATION.ADD
    || Object.keys(extra).length || Object.keys(otherFilters).length) return

  return { side, type, amount: Math.abs(amount),
    effect: amount > 0 ? CONTINUOUS_EFFECT.COST_INCREASE : CONTINUOUS_EFFECT.COST_DECREASE }
}

// Official option labels live in the locale file. Workshop rows carry them alongside the editable option.
function withLabels(rule: CardEffect, copy: AbilityText): CardEffect {
  const nested = (effects: CardEffect[]) => effects.map(effect => withLabels(effect, copy))
  const labels = copy.effects?.[rule.textKey ?? rule.choiceId ?? '']?.options

  return { ...rule, ...(rule.effects && { effects: nested(rule.effects) }),
    ...(rule.branches && { branches: rule.branches.map(branch => ({ ...branch, effects: nested(branch.effects) })) }),
    ...(rule.options && { options: rule.options.map(option => ({ ...option, name: labels?.[option.id]?.name ?? option.name,
      effects: nested(option.effects) })) }) }
}

export function catalogAbilities(source: CatalogSource) {
  const card = source.type === DEVELOPMENT_UPDATE.CARD ? source.definition : undefined
  const hero = source.type === DEVELOPMENT_UPDATE.HERO ? source.definition.power : undefined
  const copy = source.type === DEVELOPMENT_UPDATE.CARD ? source.copy : source.copy.power
  const persistent = card ?? hero?.passive
  const rows: DraftAbility[] = []

  for (const rule of card?.effects ?? hero?.effects ?? []) {
    const row = { id: crypto.randomUUID(), rule: withLabels(rule, copy) }

    rows.push(card && isBoardEvent(rule.trigger) ? { ...row, kind: ABILITY_KIND.CONTINUOUS } : { ...row, kind: ABILITY_KIND.TRIGGERED })
  }
  for (const rule of hero?.passive?.effects ?? []) rows.push({ id: crypto.randomUUID(), kind: ABILITY_KIND.CONTINUOUS, rule: withLabels(rule, copy) })
  for (const cost of persistent?.costModifiers ?? []) {
    const row = editableCost(cost)

    if (row) rows.push({ ...row, kind: ABILITY_KIND.CONTINUOUS, id: crypto.randomUUID() })
  }
  for (const modifier of persistent?.valueModifiers ?? []) rows.push({ id: crypto.randomUUID(), kind: ABILITY_KIND.CONTINUOUS,
    effect: CONTINUOUS_EFFECT.VALUE_MODIFIER, modifier })
  for (const aura of card?.auras ?? []) {
    if (editableCatalogAura(aura)) rows.push({ id: crypto.randomUUID(), kind: ABILITY_KIND.AURA, target: aura.target,
      auraType: aura.type, tag: aura.tag, attack: aura.attack, health: aura.health, reduction: aura.reduction,
      filterTag: aura.filter?.tag, includeImmune: aura.includeImmune, sourceInFormation: aura.sourceInFormation, conditions: aura.conditions ?? [] })
  }
  for (const bonus of card?.positionBonuses ?? []) {
    if (bonus.slot !== undefined) rows.push({ id: crypto.randomUUID(), kind: ABILITY_KIND.POSITION, bonus: { ...bonus, slot: bonus.slot } })
  }
  if (card?.deathReplacement === CARD_ZONE.EXILE) rows.push({ id: crypto.randomUUID(), kind: ABILITY_KIND.REPLACEMENT, destination: CARD_ZONE.EXILE })

  return rows
}

// Keep unsupported entries in their original positions, including modifiers whose order affects resolution.
function replaceEditable<T>(original: T[] | undefined, edited: T[], editable: (item: T) => boolean) {
  let index = 0
  const merged: T[] = []

  for (const item of original ?? []) {
    if (!editable(item)) merged.push(item)
    else if (index < edited.length) merged.push(edited[index++])
  }

  merged.push(...edited.slice(index))

  return original || merged.length ? merged : undefined
}

export function applyCatalogAbilities(source: CatalogSource, rows: DraftAbility[], optionLabel: (index: number) => string): CatalogSource {
  const card = source.type === DEVELOPMENT_UPDATE.CARD ? source.definition : undefined
  const hero = source.type === DEVELOPMENT_UPDATE.HERO ? source.definition.power : undefined
  const originalCopy = source.type === DEVELOPMENT_UPDATE.CARD ? source.copy : source.copy.power
  const translations: NonNullable<AbilityText['effects']> = {}
  const persistent = card ?? hero?.passive

  function serialize(rule: CardEffect): CardEffect {
    const key = rule.textKey ?? rule.choiceId
    const translation = key ? originalCopy.effects?.[key] : undefined
    const options = rule.options?.map(({ name: _name, ...option }) => ({ ...option, effects: option.effects.map(serialize) }))

    if (key) translations[key] = { ...translation, ...(options && { options: Object.fromEntries(rule.options!.map((option, index) => [
      option.id, { ...translation?.options?.[option.id], name: String(option.name ?? optionLabel(index)) },
    ])) }) }

    return { ...rule, ...(options && { options }), ...(rule.effects && { effects: rule.effects.map(serialize) }),
      ...(rule.branches && { branches: rule.branches.map(branch => ({ ...branch, effects: branch.effects.map(serialize) })) }) }
  }

  const rules = rows.filter(hasEffectRule)
  const effects = rules.filter(row => card || row.kind === ABILITY_KIND.TRIGGERED).map(row => {
    const rule = serialize(row.rule)

    if (hero) delete rule.trigger

    return rule
  })
  const valueModifiers = draftValueModifiers(rows)
  const modifiers = {
    valueModifiers: valueModifiers.length || persistent?.valueModifiers ? valueModifiers : undefined,
    costModifiers: replaceEditable(persistent?.costModifiers, draftCostModifiers(rows), cost => Boolean(editableCost(cost))),
  }

  if (source.type === DEVELOPMENT_UPDATE.CARD) {
    const definition = source.definition
    const auras = draftAuras(rows)
    const positions = rows.flatMap(row => row.kind === ABILITY_KIND.POSITION ? [row.bonus] : [])
    const replacement = rows.find(row => row.kind === ABILITY_KIND.REPLACEMENT)

    return { ...source, definition: { ...definition, ...modifiers, effects,
      auras: replaceEditable(definition.auras, auras, editableCatalogAura),
      positionBonuses: replaceEditable(definition.positionBonuses, positions, bonus => bonus.slot !== undefined),
      deathReplacement: replacement?.destination ?? (definition.deathReplacement !== CARD_ZONE.EXILE ? definition.deathReplacement : undefined) },
      copy: { ...source.copy, effects: originalCopy.effects || Object.keys(translations).length ? translations : undefined } }
  }

  const power = source.definition.power
  const passiveEffects = rules.filter(row => row.kind === ABILITY_KIND.CONTINUOUS).map(row => serialize(row.rule))
  const passive = { ...power.passive, ...modifiers, effects: passiveEffects }
  const { effects: _effects, costModifiers: _cost, valueModifiers: _values, ...passiveRules } = power.passive ?? {}
  const hasPassive = passiveEffects.length || passive.costModifiers?.length || passive.valueModifiers?.length || Object.keys(passiveRules).length

  return { ...source, definition: { ...source.definition, power: { ...power, effects, passive: hasPassive ? passive : undefined } },
    copy: { ...source.copy, power: { ...source.copy.power, effects: originalCopy.effects || Object.keys(translations).length ? translations : undefined } } }
}
