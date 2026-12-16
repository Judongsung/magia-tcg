import { RESULT_FIELD, RESULT_USE } from '../../constants/cards/results.ts'
import type { ValueModifier } from '../../game/cards/valueModifier.ts'
import { BATTLE_VALUE } from '../../constants/battle/values.ts'
import { CONTINUOUS_EFFECT } from '../../constants/workshop.ts'
import { STAT, UNIQUE_SUMMONS_STAT } from '../../constants/battle/stats.ts'
import { STATUS } from '../../constants/battle/mechanics.ts'
import { BASE_LOCALE } from '../../constants/locales.ts'
import { EFFECT_FIELD, EFFECT_SPECS, WORKSHOP_STATS } from './effectSpecs.ts'
import type { CardReferences } from './effectValidation.ts'
import { searchCardReferences, type DraftCondition, type DraftEffect } from './effectDraft.ts'
import { AURA_TYPE, CARD_ZONE, COST_OPERATION, CREATED_CARD_SOURCE, DEFAULT_CONDITION_MINIMUM, DEFAULT_UNIT_STAT_COMPARISON, EFFECT, EFFECT_SIDE, EFFECT_TARGET, REPEAT_MODE, TRIGGER } from '../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { ABILITY_KIND, OPTION_NUMBER_PLACEHOLDER } from '../../constants/workshop.ts'
import { hasEffectRule, type DraftAbility } from './abilities.ts'
import { statLabel } from '../../locales/battleText.ts'
import type { CardDefinition, CardEffect, CardFilter } from '../../game/cards/definition.ts'
import { resolveAbilityText, CARD_FORMAT, appendPassiveAbilities, renderRuleText } from '../../locales/abilityTemplate.ts'
import type { AbilityText, GameText, RuleTextPart } from '../../locales/types.ts'
import { supportsAbility, validCardAbilities, draftCardDefinition, type CardDraft } from '../cardDraft.ts'

const EQUIPMENT_BONUS = '{bonus}'
const EQUIPMENT_TAG = '{tag}'
const CONDITIONS_PLACEHOLDER = '{conditions}'
const EXTEND_POISON_TEMPLATE = 'extendPoison'
const EXILE_PAIR_TEMPLATE = 'exilePair'
const TEMPORARY_EXILE_KEYWORD = '{temporary-exile}'
const TIMED_BUFF_TEMPLATE = 'timedBuff'
const CARD_COST_REDUCTION_TEMPLATE = 'cardCostReduction'
const CARD_COST_INCREASE_TEMPLATE = 'cardCostIncrease'
const ADJUSTED_SOURCE_COPY_TEMPLATE = 'createAdjustedSourceCopy'
const KEYWORD_TRIGGERS = new Set<string>([TRIGGER.ENTER, TRIGGER.DEATH, TRIGGER.TURN_START, TRIGGER.TURN_END, TRIGGER.PROJECT])
const ALTERNATIVES = new Intl.ListFormat(BASE_LOCALE, { type: 'disjunction' })

function costFilterText(filter: CardFilter | undefined, path: string, text: GameText) {
  const { params } = text.workshopEffects

  return [
    filter?.minCost !== undefined && params.minCostText.replace('{cost}', `{${path}.filter.minCost}`),
    filter?.maxCost !== undefined && params.maxCostText.replace('{cost}', `{${path}.filter.maxCost}`),
  ].filter(Boolean).join(' ')
}

function repeatText(rule: CardEffect, path: string, text: GameText, conditions: string) {
  const { params, names } = text.workshopEffects
  const condition = rule.repeatWhile
  const amount = `{${path}.amount}`
  const repeatedEffects = rule.effects?.length === 1 && rule.effects[0].type === EFFECT.DRAW
    ? params.repeatDrawBody.replace('{amount}', `{${path}.effects.0.amount}`)
    : params.repeatBody.replace('{effects}', rule.effects?.map(effect => names[effect.type]).join(', ') ?? '')
  let repeatRule = params.repeatCountText.replace('{amount}', amount)

  if (condition?.type === REPEAT_MODE.CONDITIONS) repeatRule = params.repeatConditionText.replace('{conditions}', conditions)
  if (condition?.type === REPEAT_MODE.DRAWN_CARD) {
    const { filter } = condition
    const description = [
      costFilterText(filter, path + '.repeatWhile', text),
      filter.faction && text.catalog.factions[filter.faction],
      filter.collectible !== undefined && (filter.collectible ? text.catalog.collectible : text.catalog.generated),
      filter.tag && (text.keywords[filter.tag]?.name ?? text.cardFrame.tags[filter.tag] ?? filter.tag),
      filter.type ? text.cardFrame.types[filter.type as CardDefinition['type']] : params.repeatDrawAny,
      filter.cardId && `{${path}.repeatWhile.filter.cardId:card}`,
    ].filter(Boolean).join(' ')

    const exclusions = [
      filter.excludeTag && (text.keywords[filter.excludeTag]?.name ?? text.cardFrame.tags[filter.excludeTag] ?? filter.excludeTag),
      filter.excludeCardId && `{${path}.repeatWhile.filter.excludeCardId:card}`,
    ].filter(Boolean).join(', ')

    repeatRule = params.repeatDrawText.replace('{filter}', description)
    if (exclusions) repeatRule += ' ' + params.repeatExclusions.replace('{excluded}', exclusions)
  }
  if (condition && rule.amount !== undefined) repeatRule += ' ' + params.repeatLimitText.replace('{amount}', amount)

  return { repeatedEffects, repeatRule }
}

function modifierTokens(modifier: ValueModifier, text: GameText) {
  const labels = text.workshopEffects
  const tag = modifier.tag
  const valueLabel = labels.values[modifier.value]
  const value = modifier.value === BATTLE_VALUE.STATUS_STACKS
    ? `{${modifier.status}} ${valueLabel}` : valueLabel
  const tagLabel = tag && (text.keywords[tag] ? `{${tag}}` : text.cardFrame.tags[tag] ?? tag)
  const linkLabel = modifier.linkedToSide && labels.params.linkedToSideText.replace('{side}', labels.sides[modifier.linkedToSide])

  const description = tagLabel ? `${tagLabel} ${value}` : value

  return { side: labels.sides[modifier.side], value: linkLabel ? `${description} (${linkLabel})` : description, amount: String(modifier.amount) }
}

export function conditionTemplate(condition: DraftCondition, text: GameText) {
  return condition.template ?? text.workshopEffects.conditionNames[condition.type]
}

export function effectTemplate(row: DraftEffect, text: GameText) {
  const { rule } = row
  if (rule.type === EFFECT.EXILE && rule.secondaryTarget) return row.template ?? text.workshopEffects.templates[EXILE_PAIR_TEMPLATE]
  if (rule.type === EFFECT.BUFF && rule.duration != null) return row.template ?? text.workshopEffects.templates[TIMED_BUFF_TEMPLATE]
  if (rule.type === EFFECT.CREATE_ADJUSTED_CARD && rule.cardSource === CREATED_CARD_SOURCE.SELF) {
    return row.template ?? text.workshopEffects.templates[ADJUSTED_SOURCE_COPY_TEMPLATE]
  }
  if (rule.type === EFFECT.SET_CARD_COST && rule.operation === COST_OPERATION.ADD) {
    const template = (rule.amount ?? 0) < 0 ? CARD_COST_REDUCTION_TEMPLATE : CARD_COST_INCREASE_TEMPLATE

    return row.template ?? text.workshopEffects.templates[template]
  }

  const template = rule.type === EFFECT.EXTEND_STATUS && rule.status === STATUS.POISON
    ? EXTEND_POISON_TEMPLATE : rule.type

  if (row.template !== undefined) return row.template

  const labels = text.workshopEffects
  let description = rule.type === EFFECT.DRAW && rule.resultRefs?.condition?.field === RESULT_FIELD.PRIOR_STATUS
    ? labels.params.resultPriorDraw : labels.templates[template]

  if (rule.copySourceStats) description += labels.params.copySourceStatsText
  if (rule.oncePerGameKey) description += labels.params.oncePerGameText
  if (rule.amountIfTargetHasStatus) description += labels.params.alternateDamageText
  if (rule.ifTargetHasStatus) {
    description += labels.params.alternateStatusText
    if (rule.ifTargetHasStatus.applyStatus === STATUS.COOLING) {
      if (rule.ifTargetHasStatus.duration === null) description += labels.params.permanentCoolingText
      else if (rule.ifTargetHasStatus.duration !== undefined) description += labels.params.timedCoolingText
    }
  }
  if (rule.discardAtTurnEnd) {
    if (rule.type === EFFECT.DRAW) description += labels.params.discardAtTurnEndText
    else if (rule.zone === CARD_ZONE.HAND) description += labels.params.discardCreatedText
    else description += labels.params.discardRetrievedText
  }
  if (rule.excludeSource) description += labels.params.excludeSourceText
  if (rule.untilLeavesHand) description += labels.params.untilLeavesHandText
  if (rule.applierSide === EFFECT_SIDE.ENEMY) description += labels.params.enemyApplierText
  const multiplier = rule.resultRefs?.amount?.multiplier

  if (typeof multiplier === 'object') {
    const tag = text.keywords[multiplier.tag]?.name ?? text.cardFrame.tags[multiplier.tag] ?? multiplier.tag

    description += labels.params.resultDamageTagText.replace('{tag}', tag)
  }

  return description
}

export function abilityTemplate(row: DraftAbility, text: GameText) {
  if (hasEffectRule(row)) return effectTemplate(row, text)
  if (row.kind === ABILITY_KIND.POSITION) {
    const labels = text.workshopEffects.params
    const parts = [labels.positionText]

    if (row.bonus.attack) parts.push(labels.positionAttack)
    if (row.bonus.tag) parts.push(labels.positionTag)
    if (row.bonus.adjacentReduction) parts.push(labels.positionReduction)
    if (row.bonus.afterAttackTag) parts.push(labels.positionAfterAttack)

    return row.template ?? parts.join(' ')
  }
  if (row.kind === ABILITY_KIND.AURA && row.auraType === AURA_TYPE.STAT_FROM_SOLE_ENEMY_ATTACK) return row.template ?? text.workshopEffects.params.auraSoleEnemy
  if (row.kind === ABILITY_KIND.AURA && row.auraType === AURA_TYPE.SET_ATTACK_FROM_SOURCE) return row.template ?? text.workshopEffects.params.auraCopy
  if (row.kind === ABILITY_KIND.AURA && row.auraType === AURA_TYPE.STAT) {
    const labels = text.workshopEffects.params
    const fixed = !row.attackFrom || row.attack || row.health ? labels.auraStats : ''

    return row.template ?? [fixed, row.attackFrom && labels.auraSource].filter(Boolean).join(' ')
  }
  if (row.kind === ABILITY_KIND.AURA && row.auraType === AURA_TYPE.DAMAGE_REDUCTION) return row.template ?? text.workshopEffects.params.auraReduction
  if (row.kind === ABILITY_KIND.AURA && (row.sourceInFormation || row.filterTag || row.target && ![EFFECT_TARGET.SELF, EFFECT_TARGET.OTHER_FRIENDLY_UNITS].some(t => t === row.target))) return row.template ?? text.workshopEffects.params.auraKeyword
  if (row.kind === ABILITY_KIND.AURA) return row.template ?? (row.target === EFFECT_TARGET.OTHER_FRIENDLY_UNITS
    ? text.workshopEffects.params.otherFriendlyAuraText : text.workshopEffects.params.auraText)
  if (row.kind === ABILITY_KIND.REPLACEMENT) return row.template ?? text.workshopEffects.exileText

  return row.template ?? text.workshopEffects.continuousEffects[row.effect].text
}

export type DescriptionPreview = { text: string; textParts?: RuleTextPart[]; error?: string }

function sourceText(parts: RuleTextPart[]) {
  return parts.map(part => typeof part === 'string' ? part : 'keywordId' in part ? `{${part.keywordId}}` : `{cards.${part.cardId}:${CARD_FORMAT}}`).join('')
}

function renderDescription(source: string, tokens: Record<string, string>, render: (source: string) => DescriptionPreview, text: GameText) {
  try {
    const expanded = source.replace(/\{([^{}]+)\}/g, (original, token: string) => {
      if (Object.hasOwn(tokens, token)) return tokens[token]
      if (Object.hasOwn(text.keywords, token) || token.endsWith(':' + CARD_FORMAT)) return original

      throw new Error(`Unknown description token: ${original}`)
    })

    return { expanded, preview: render(expanded) }
  } catch (error) {
    return { expanded: '', preview: { text: '', error: error instanceof Error ? error.message : String(error) } }
  }
}

export function descriptionPreview<T extends AbilityText & { passiveText?: string }>(
  source: T, rules: Parameters<typeof renderRuleText>[1], text: GameText, id: string,
) {
  try {
    const active = resolveAbilityText(source, rules, text, id)
    const passive = source.passiveText && renderRuleText(source.passiveText, rules, text, id)
    const copy = passive ? appendPassiveAbilities(active, [passive.textParts ?? [passive.text]], text.keywords) : active

    return { copy, valid: true }
  } catch (error) {
    return { copy: { ...source, keywordIds: [] }, valid: false, error: String(error) }
  }
}

export function draftPreview(draft: CardDraft, text: GameText, references?: CardReferences) {
  const definition = draftCardDefinition(draft)
  const preview = abilityPreview(draft, definition, text)
  const valid = validCardAbilities(draft, references)

  if (draft.description !== undefined) {
    const source = { ...preview.source, text: draft.description }
    const manual = descriptionPreview(source, definition, text, draft.id)

    return { ...preview, ...manual, source, valid: manual.valid && valid }
  }

  return { ...preview, valid: preview.valid && valid }
}

export function abilityPreview(draft: Pick<CardDraft, 'id' | 'name' | 'conditions' | 'abilities'> & Partial<Pick<CardDraft, 'effectText' | 'type' | 'projectStat'>>,
  rules: Parameters<typeof renderRuleText>[1], text: GameText) {
  const labels = text.workshopEffects
  const heroPower = draft.type === undefined
  const supportsContinuous = draft.type === undefined || supportsAbility(draft.type, ABILITY_KIND.CONTINUOUS)
  const ids = new Set<string>()
  const choices: NonNullable<AbilityText['effects']> = {}

  function collectOptions(rule: CardEffect) {
    if (rule.type === EFFECT.CHOOSE_ONE && rule.choiceId) {
      choices[rule.choiceId] = { options: Object.fromEntries((rule.options ?? []).map((option, index) => [
        option.id, { name: String(option.name ?? labels.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1))) },
      ])) }
    }
    for (const group of [...rule.options ?? [], ...rule.branches ?? []]) group.effects.forEach(collectOptions)
    rule.effects?.forEach(collectOptions)
  }
  const parts: RuleTextPart[] = draft.effectText ? [draft.effectText] : []
  const passive: RuleTextPart[][] = []
  const activeSources = draft.effectText ? [draft.effectText] : []
  const passiveSources: string[] = []
  let activeIndex = 0
  let passiveIndex = 0
  const render = (source: string, location: string, usedKeywords?: Set<string>) =>
    renderRuleText(source, rules, text, location, usedKeywords)
  const describeConditions = (conditions: DraftCondition[] = []) => conditions.map((condition, index) =>
    renderDescription(conditionTemplate(condition, text), {
      side: labels.sides[condition.side ?? EFFECT_SIDE.FRIENDLY],
      tag: condition.filter?.tag ? (text.keywords[condition.filter.tag]?.name ?? text.cardFrame.tags[condition.filter.tag] ?? condition.filter.tag) + ' ' : '',
      status: text.keywords[condition.status ?? '']?.name ?? condition.status ?? '',
      faction: text.catalog.factions[condition.faction ?? ''] ?? '',
      card: condition.cardId && Object.hasOwn(text.cards, condition.cardId) ? `{cards.${condition.cardId}:${CARD_FORMAT}}` : condition.cardId ?? '',
      min: String(condition.min ?? DEFAULT_CONDITION_MINIMUM),
      comparison: condition.not ? labels.below : labels.atLeast,
      stat: condition.stat ? statLabel(text, condition.stat) : '',
    }, source => render(source, `${draft.id}.conditions.${index}`), text))
  const joinConditions = (conditions: ReturnType<typeof describeConditions>) => conditions.map(item => item.expanded).filter(Boolean).join(', ')
  const append = (preview: DescriptionPreview, isContinuous = false, source?: string) => {
    if (!preview.text) return

    const description = preview.textParts ?? [preview.text]

    const sources = heroPower && isContinuous ? passiveSources : activeSources

    sources.push(source ?? sourceText(description))
    if (heroPower && isContinuous) {
      passive.push(description)
      return
    }
    if (parts.length) parts.push(' ')

    parts.push(...description)
  }

  const appendRuleText = (source: string) => append(render(source, draft.id, ids), false, source)

  if (draft.type === CARD_TYPES.EQUIPMENT && rules && 'equip' in rules && rules.equip) {
    const { attack, health, filter } = rules.equip
    const signed = (amount: number | undefined, field: string) => amount ? (amount > 0 ? '+' : '') + field : '0'

    if (filter?.tag) {
      const tag = text.cardFrame.tags[filter.tag] ?? text.keywords[filter.tag]?.name ?? filter.tag

      appendRuleText(labels.equipmentRestriction.replace(EQUIPMENT_TAG, () => tag))
    }
    if (attack || health) {
      const bonus = signed(attack, '{equip.attack}') + '/' + signed(health, '{equip.health}')

      appendRuleText(labels.equipmentBonus.replace(EQUIPMENT_BONUS, bonus))
    }
    if (rules.preventLethalOnce) appendRuleText(labels.equipmentProtection)
  }

  if (draft.type === CARD_TYPES.UNIT && rules && 'admissionConditions' in rules && rules.admissionConditions?.length) {
    const admission = joinConditions(describeConditions(rules.admissionConditions))

    if (admission) append(render(`{admission}: ${admission}`, draft.id, ids))
  }

  const conditions = describeConditions(draft.conditions)
  const conditionText = joinConditions(conditions)

  if (conditionText) append(render(labels.useConditionText.replace(CONDITIONS_PLACEHOLDER, () => conditionText), draft.id, ids))

  const rows = draft.abilities.map(row => {
    if (!hasEffectRule(row)) {
      const tokens: Record<string, string> = {}
      const conditions = row.kind === ABILITY_KIND.AURA ? describeConditions(row.conditions) : []

      if (row.kind === ABILITY_KIND.POSITION) {
        const bonus = row.bonus

        tokens.slot = String(bonus.slot)
        tokens.attack = String(bonus.attack ?? 0)
        tokens.reduction = String(bonus.adjacentReduction ?? 0)
        tokens.tag = bonus.tag ? '{' + bonus.tag + '}' : ''
        tokens.afterAttackTag = bonus.afterAttackTag ? '{' + bonus.afterAttackTag + '}' : ''
      }
      if (row.kind === ABILITY_KIND.AURA) {
        tokens.condition = joinConditions(conditions)
        tokens.target = labels.targets[row.target ?? EFFECT_TARGET.SELF]
        tokens.attackScale = String(row.attackScale ?? 0)
        tokens.healthScale = String(row.healthScale ?? 0)
        if (row.connected !== undefined) tokens.target += ' (' + (row.connected ? labels.params.connectedTarget : labels.params.unconnectedTarget) + ')'
        if (row.filterTag) tokens.target += ' (' + (text.cardFrame.tags[row.filterTag] ?? row.filterTag) + ')'
        if (row.sourceInFormation) tokens.condition += labels.params.sourceInFormation + ' '
        tokens.attack = String(row.attack ?? 0)
        tokens.health = String(row.health ?? 0)
        tokens.reduction = String(row.reduction ?? 0)
        if (row.tag) tokens.tag = text.keywords[row.tag] ? '{' + row.tag + '}' : text.cardFrame.tags[row.tag] ?? row.tag
      }
      if (row.kind === ABILITY_KIND.CONTINUOUS && row.effect === CONTINUOUS_EFFECT.VALUE_MODIFIER) {
        Object.assign(tokens, modifierTokens(row.modifier, text))
      } else if (row.kind === ABILITY_KIND.CONTINUOUS) {
        tokens.side = labels.sides[row.side]
        tokens.type = text.cardFrame.types[row.type]
        tokens.amount = String(row.amount)
      }

      const { preview } = renderDescription(abilityTemplate(row, text), tokens, source => render(source, row.id, ids), text)

      if (supportsContinuous) append(preview, row.kind === ABILITY_KIND.CONTINUOUS)

      return { ...preview, conditions: conditions.map(item => item.preview) }
    }
    const rule = row.rule
    const spec = EFFECT_SPECS[rule.type]
    const path = heroPower && row.kind === ABILITY_KIND.CONTINUOUS
      ? `passive.effects.${passiveIndex++}` : `effects.${activeIndex++}`

    collectOptions(rule)
    const effectConditions = describeConditions(rule.conditions)
    const condition = joinConditions(effectConditions)
    const triggerText = rule.playedCardType
      ? labels.playedTypeCondition.replace('{type}', text.cardFrame.types[rule.playedCardType])
      : rule.trigger === TRIGGER.PLAY && draft.type === CARD_TYPES.UNIT
        ? `{${TRIGGER.PLAY}}`
        : rule.trigger && KEYWORD_TRIGGERS.has(rule.trigger) && Object.hasOwn(text.keywords, rule.trigger)
          ? `{${rule.trigger}}`
          : labels.triggers[rule.trigger!]
    const tokens: Record<string, string> = {
      trigger: triggerText,
      reaction: labels.triggers[rule.reactionTrigger!] ?? '',
      condition: (rule.requiresTargetKey ? labels.params.requiresTargetText : '') + (condition ? condition + ' ' : ''),
      target: labels.targets[rule.target ?? spec?.defaultTarget ?? ''] ?? '', card: rule.cardId ? `{${path}.cardId:${CARD_FORMAT}}` : labels.any,
      zone: labels.zones[rule.zone!] ?? '', status: rule.status ? '{' + rule.status + '}' : '',
      to: labels.zones[rule.to!] ?? '', toCard: rule.toCardId ? `{${path}.toCardId:${CARD_FORMAT}}` : '',
      side: labels.sides[rule.side ?? EFFECT_SIDE.FRIENDLY], secondaryTarget: labels.targets[rule.secondaryTarget!] ?? '',
      tagPool: rule.tagPool?.map(tag => '{' + tag + '}').join('·') ?? '',
      tag: rule.tag && Object.hasOwn(text.keywords, rule.tag) ? '{' + rule.tag + '}' : text.cardFrame.tags[rule.tag!] ?? '',
    }

    if (rule.type === EFFECT.EXILE && rule.temporaryExile) tokens.exile = TEMPORARY_EXILE_KEYWORD
    if (rule.target === EFFECT_TARGET.CHOSEN_ENEMY_UNIT && rule.filter?.maxCost !== undefined) {
      tokens.target = labels.params.chosenEnemyUnitMaxCost.replace('{cost}', `{${path}.filter.maxCost}`)
    }
    if (rule.type === EFFECT.MOVE_CARD && rule.target === EFFECT_TARGET.CHOSEN_HAND_CARD) {
      tokens.target = [labels.params.chosenFromHand, costFilterText(rule.filter, path, text)].filter(Boolean).join(' ')
    }
    if (rule.selection) {
      const range = rule.selection.max === undefined ? labels.params.minimumTargetsText : labels.params.targetRangeText

      tokens.target += range.replace('{min}', `{${path}.selection.min}`).replace('{max}', `{${path}.selection.max}`)
    }
    if (rule.activeZone === CARD_ZONE.HAND) tokens.trigger = labels.whileInHand.replace('{trigger}', tokens.trigger)
    if (rule.type === EFFECT.REPEAT) {
      const conditions = rule.repeatWhile?.type === REPEAT_MODE.CONDITIONS ? rule.repeatWhile.conditions : []
      Object.assign(tokens, repeatText(rule, path, text, joinConditions(describeConditions(conditions))))
    }
    if (rule.modifier) Object.assign(tokens, modifierTokens(rule.modifier, text), { amount: `{${path}.modifier.amount}` })

    for (const field of Object.values(EFFECT_FIELD)) {
      const fallback = spec?.numberDefaults?.[field]

      if (rule[field] !== undefined) tokens[field] = `{${path}.${field}}`
      else if (fallback !== undefined) tokens[field] = String(fallback)
    }
    if (rule.type === EFFECT.SET_CARD_COST && rule.operation === COST_OPERATION.ADD) tokens.amount = `{${path}.amount:abs}`

    if (rule.amountIfTargetHasStatus) {
      tokens.damageStatus = `{${rule.amountIfTargetHasStatus.status}}`
      tokens.alternateDamage = `{${path}.amountIfTargetHasStatus.amount}`
    }
    if (rule.ifTargetHasStatus) {
      const alternate = rule.ifTargetHasStatus

      tokens.priorStatus = `{${alternate.status}}`
      tokens.alternateStatus = `{${alternate.applyStatus}}`
      tokens.alternateStacks = alternate.stacks === undefined ? '1' : `{${path}.ifTargetHasStatus.stacks}`
      if (alternate.duration != null) tokens.alternateDuration = `{${path}.ifTargetHasStatus.duration}`
    }
    if (rule.amountPerFriendlyUnit?.tag) {
      const tag = rule.amountPerFriendlyUnit.tag

      tokens.amount = labels.params.unitCountAmount.replace('{tag}', text.keywords[tag]?.name ?? text.cardFrame.tags[tag] ?? tag)
    }
    if (rule.type === EFFECT.DESTROY_WEAKER_ENEMY) {
      const comparison = rule.comparison ?? DEFAULT_UNIT_STAT_COMPARISON

      tokens.sourceStat = text.cardFrame[comparison.source]
      tokens.targetStat = text.cardFrame[comparison.target]
    }
    if (rule.type === EFFECT.SEARCH_CARD) {
      tokens[EFFECT_FIELD.AMOUNT] ??= String(rule.amount ?? 1)
      const cards = searchCardReferences(rule).map((_, index) => rule.cardId ? tokens.card : `{${path}.cardIds.${index}:${CARD_FORMAT}}`)

      tokens.card = cards.length ? ALTERNATIVES.format(cards) : labels.anySearchCard
      tokens.fromZones = ALTERNATIVES.format((rule.fromZones ?? []).map(zone => labels.zones[zone] ?? zone))
    }
    if (rule.type === EFFECT.CREATE_ADJUSTED_CARD) {
      tokens.createdIncrease = rule.costIncrease
        ? labels.params.createdIncreaseText.replace(OPTION_NUMBER_PLACEHOLDER, `{${path}.costIncrease}`) : ''
      tokens.createdDiscount = rule.costReduction
        ? labels.params.createdDiscountText.replace(OPTION_NUMBER_PLACEHOLDER, `{${path}.costReduction}`) : ''
      tokens.createdFloor = rule.minimumCost
        ? labels.params.createdFloorText.replace(OPTION_NUMBER_PLACEHOLDER, `{${path}.minimumCost}`) : ''
      tokens.createdShuffle = rule.zone === CARD_ZONE.DECK && rule.shuffle ? labels.params.createdShuffleText : ''
    }

    for (const [use, ref] of Object.entries(rule.resultRefs ?? {})) {
      const field = labels.resultFields[ref.field] + (ref.status ? ' (' + text.keywords[ref.status]?.name + ')' : '')
      const result = labels.params.resultName.replace('{index}', String(ref.resultIndex + 1)).replace('{field}', field)

      if (use === RESULT_USE.CONDITION) {
        const range = ref.max === undefined ? labels.params.resultRange : labels.params.resultBounded

        tokens.condition += range.replace('{result}', result).replace('{min}', String(ref.min ?? 1)).replace('{max}', String(ref.max))
      } else if (use === RESULT_USE.TARGET) {
        tokens.target = labels.params.resultTarget.replace('{target}', tokens.target).replace('{result}', result)
      } else {
        const multiplier = ref.multiplier === undefined ? '' : ` × {${path}.resultRefs.${use}.multiplier}`

        tokens[use] = '(' + result + multiplier
          + (ref.offset ? (ref.offset > 0 ? ' + ' : ' − ') + Math.abs(ref.offset) : '') + ')'
      }
    }

    const { expanded, preview } = renderDescription(effectTemplate(row, text), tokens, source => render(source, row.id, ids), text)

    if (row.kind === ABILITY_KIND.TRIGGERED || supportsContinuous) append(preview, row.kind === ABILITY_KIND.CONTINUOUS, expanded)

    return { ...preview, conditions: effectConditions.map(item => item.preview) }
  })

  if (draft.type === CARD_TYPES.UNIT && rules) {
    if ('blocksEnemyExileReturn' in rules && rules.blocksEnemyExileReturn) appendRuleText(labels.params.blocksEnemyExileReturnText)
    if ('skipEnterOnExileReturn' in rules && rules.skipEnterOnExileReturn) appendRuleText(labels.params.skipEnterOnExileReturnText)
  }

  if (rules && 'selfCostModifier' in rules && rules.selfCostModifier) {
    const { stat, multiplier } = rules.selfCostModifier
    const template = multiplier < 0 ? labels.params.selfCostDecrease : labels.params.selfCostIncrease
    const source = template.replace('{stat}', statLabel(text, stat))

    appendRuleText(source)
  }

  const projectStat = draft.projectStat ?? STAT.SPELLS
  const projectName = draft.type === CARD_TYPES.PROJECT && (projectStat === UNIQUE_SUMMONS_STAT ? labels.params.uniqueSummons : WORKSHOP_STATS.some(stat => stat === projectStat)
    ? statLabel(text, projectStat) : text.cards[draft.id]?.project?.name)

  const copy: AbilityText & { keywordIds: string[]; project?: { name: string } } = {
    name: draft.name.trim() || text.workshop.newCard,
    text: parts.map(part => typeof part === 'string' ? part : part.name).join(''),
    textParts: parts,
    keywordIds: [...ids],
    effects: choices,
    ...(projectName && { project: { name: projectName } }),
  }
  const conditionPreviews = conditions.map(item => item.preview)

  return {
    copy: appendPassiveAbilities(copy, passive, text.keywords),
    source: {
      name: copy.name, text: activeSources.join(' '), effects: choices, project: copy.project,
      ...(passive.length && { passiveText: passiveSources.join('\n') }),
    },
    rows,
    conditions: conditionPreviews,
    valid: conditionPreviews.every(condition => !condition.error)
      && rows.every(row => !row.error && row.conditions.every(condition => !condition.error)),
  }
}
