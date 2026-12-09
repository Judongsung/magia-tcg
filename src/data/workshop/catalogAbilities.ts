import { cardTraits, projectOptions } from './cardRules.ts'
import { AURA_ATTACK_SOURCE, AURA_TYPE, CARD_ZONE, COST_OPERATION, EFFECT_SIDE, TRIGGER } from '../../constants/cards/effects.ts'
import { isBoardEvent } from '../../constants/battle/hooks.ts'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { ABILITY_KIND, CARD_DRAFT_LIMITS, CONTINUOUS_EFFECT, WORKSHOP_AURA_TARGETS, WORKSHOP_AURA_TYPES } from '../../constants/workshop.ts'
import type { CardDefinition, CardEffect, CostModifier } from '../../game/cards/definition.ts'
import type { AbilityText } from '../../locales/types.ts'
import { reidentifyCatalogSource, type CardSource, type HeroSource, type CatalogSource } from '../developmentCatalog.ts'
import { DRAFT_CARD_TYPES, draftCardDefinition, type CardDraft } from './cardDraft.ts'
import { heroDefinition, type HeroDraft } from './heroDraft.ts'
import { CENTERED_ART } from '../../constants/artwork.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import type { DraftAbility } from './effects/abilities.ts'

type Aura = NonNullable<CardDefinition['auras']>[number]

export function editableCatalogAura({ type, target, tag, attack, health, attackFrom, attackScale, healthScale, reduction, sourceInFormation, includeImmune, filter, conditions, ...extra }: Aura) {
  const { tag: filterTag, connected, ...otherFilters } = filter ?? {}

  return WORKSHOP_AURA_TYPES.includes(type) && WORKSHOP_AURA_TARGETS.includes(target)
    && (type !== AURA_TYPE.GRANT_TAG || Boolean(tag))
    && (attackFrom === undefined || type === AURA_TYPE.STAT && attackFrom === AURA_ATTACK_SOURCE)
    && [attack, health, reduction, attackScale, healthScale].every(n => n === undefined || Number.isSafeInteger(n))
    && (includeImmune === undefined || typeof includeImmune === 'boolean')
    && (filterTag === undefined || Boolean(filterTag)) && (connected === undefined || typeof connected === 'boolean')
    && !Object.keys(otherFilters).length && (sourceInFormation === undefined || typeof sourceInFormation === 'boolean')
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
    const row = { id: crypto.randomUUID(), rule: withLabels(hero ? { ...rule, trigger: TRIGGER.PLAY } : rule, copy) }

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
      filterTag: aura.filter?.tag, connected: aura.filter?.connected, attackFrom: aura.attackFrom,
      attackScale: aura.attackScale, healthScale: aura.healthScale, includeImmune: aura.includeImmune, sourceInFormation: aura.sourceInFormation, conditions: aura.conditions ?? [] })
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

export function catalogCardDraft(source: CardSource): CardDraft {
  const { definition: card, copy } = source

  return {
    id: card.id, name: copy.name, type: card.type, cost: card.cost, faction: card.faction, tags: card.tags,
    attack: card.attack ?? CARD_DRAFT_LIMITS.MIN_ATTACK, health: card.health ?? CARD_DRAFT_LIMITS.MIN_HEALTH,
    collectible: card.collectible, designatedSlot: card.designatedSlot, conditions: card.conditions,
    admissionConditions: card.admissionConditions, equip: card.equip, preventLethalOnce: card.preventLethalOnce,
    traits: cardTraits(card), projectOptions: projectOptions(card.project),
    projectGoal: card.project?.goal, projectStat: card.project?.stat,
    artwork: card.artUrl ? { url: card.artUrl, crop: card.artCrop ?? CENTERED_ART } : undefined,
    effectText: '', description: copy.text, abilities: catalogAbilities(source),
  }
}

export function copyOfficialCard(definition: CardDefinition, copy: CardSource['copy']): CardDraft {
  const source = reidentifyCatalogSource({ type: DEVELOPMENT_UPDATE.CARD, definition, copy }, crypto.randomUUID())

  if (source.type !== DEVELOPMENT_UPDATE.CARD) throw new Error('Expected a card source')

  const draft = catalogCardDraft(source)

  for (const row of draft.abilities) {
    if ('rule' in row && row.rule.oncePerGameKey) row.rule.oncePerGameKey = crypto.randomUUID()
  }

  return draft
}

export function catalogHeroDraft(source: HeroSource): HeroDraft {
  const { definition: hero, copy } = source

  return {
    id: hero.id, name: copy.name, faction: hero.faction, cost: hero.power.cost,
    powerName: copy.power.name, description: copy.power.text, passiveDescription: copy.power.passiveText,
    dialogues: copy.dialogues, conditions: hero.power.conditions ?? [], abilities: catalogAbilities(source),
    artwork: hero.portraitUrl ? { url: hero.portraitUrl, crop: hero.portraitCrop ?? CENTERED_ART } : undefined,
  }
}

function catalogTranslations(source: CatalogSource, optionLabel: (index: number) => string) {
  const originalCopy = source.type === DEVELOPMENT_UPDATE.CARD ? source.copy : source.copy.power
  const translations: NonNullable<AbilityText['effects']> = {}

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

  return { serialize, copy: () => originalCopy.effects || Object.keys(translations).length ? translations : undefined }
}

export function applyCardDraft(source: CardSource, draft: CardDraft, optionLabel: (index: number) => string): CardSource {
  const { definition: original, copy } = source
  const card = draftCardDefinition(draft)
  const labels = catalogTranslations(source, optionLabel)
  const unit = card.type === CARD_TYPES.UNIT
  const sameType = original.type === card.type
  const definition: CardDefinition = {
    ...original, ...card, effects: card.effects.map(labels.serialize),
    attack: card.attack, health: card.health, designatedSlot: card.designatedSlot,
    equip: card.equip, preventLethalOnce: sameType ? draft.preventLethalOnce : card.preventLethalOnce,
    admissionConditions: card.admissionConditions,
    project: card.project,
    artCrop: draft.artwork && draft.artwork.crop !== (original.artCrop ?? CENTERED_ART) ? card.artCrop : original.artCrop,
    auras: replaceEditable(sameType ? original.auras : undefined, card.auras ?? [], editableCatalogAura),
    positionBonuses: replaceEditable(sameType ? original.positionBonuses : undefined, card.positionBonuses ?? [], bonus => bonus.slot !== undefined),
    costModifiers: replaceEditable(sameType ? original.costModifiers : undefined, card.costModifiers ?? [], cost => Boolean(editableCost(cost))),
    valueModifiers: card.valueModifiers ?? (sameType && original.valueModifiers ? [] : undefined),
    deathReplacement: card.deathReplacement ?? (unit && original.deathReplacement !== CARD_ZONE.EXILE ? original.deathReplacement : undefined),
  }

  return { ...source, definition, copy: { ...copy, name: draft.name, text: draft.description ?? copy.text,
    project: card.project ? copy.project ?? { name: draft.name } : undefined, effects: labels.copy() } }
}

export function applyHeroDraft(source: HeroSource, draft: HeroDraft, optionLabel: (index: number) => string): HeroSource {
  const { definition: original, copy } = source
  const hero = heroDefinition(draft)
  const labels = catalogTranslations(source, optionLabel)
  const effects = hero.power.effects.map(labels.serialize)
  const previous = original.power.passive
  const edited = hero.power.passive
  const passive = {
    ...previous, effects: (edited?.effects ?? []).map(labels.serialize),
    costModifiers: replaceEditable(previous?.costModifiers, edited?.costModifiers ?? [], cost => Boolean(editableCost(cost))),
    valueModifiers: edited?.valueModifiers ?? (previous?.valueModifiers ? [] : undefined),
  }
  const { effects: _effects, costModifiers: _cost, valueModifiers: _values, ...other } = previous ?? {}
  const hasPassive = passive.effects.length || passive.costModifiers?.length || passive.valueModifiers?.length || Object.keys(other).length
  const conditions = original.power.conditions || draft.conditions.length ? hero.power.conditions : undefined

  return { ...source, definition: { ...original, faction: hero.faction,
    portraitUrl: hero.portraitUrl, portraitCrop: draft.artwork && draft.artwork.crop !== CENTERED_ART ? hero.portraitCrop : original.portraitCrop,
    power: { ...original.power, cost: hero.power.cost, effects, conditions, passive: hasPassive ? passive : undefined } },
    copy: { ...copy, name: draft.name, dialogues: draft.dialogues,
      power: { ...copy.power, name: draft.powerName, text: draft.description ?? copy.power.text,
        passiveText: draft.passiveDescription, effects: labels.copy() } } }
}
