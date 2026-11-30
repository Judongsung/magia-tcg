import { EFFECT_FIELD, type DraftCondition, type DraftEffect } from './effectRules.ts'
import { CARD_ZONE, EFFECT, EFFECT_SIDE } from '../../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { ABILITY_KIND, OPTION_NUMBER_PLACEHOLDER } from '../../../constants/workshop.ts'
import { hasEffectRule, type DraftAbility } from './abilities.ts'
import { statLabel } from '../../../locales/battleText.ts'
import type { CardEffect } from '../../../game/cards/definition.ts'
import { appendPassiveAbilities, renderRuleText } from '../../../locales/abilityTemplate.ts'
import type { AbilityText, GameText, RuleTextPart } from '../../../locales/types.ts'
import { draftCardDefinition, type CardDraft } from '../cardDraft.ts'

const CONDITIONS_PLACEHOLDER = '{conditions}'

export function conditionTemplate(condition: DraftCondition, text: GameText) {
  return condition.template ?? text.workshopEffects.conditionNames[condition.type]
}

export function effectTemplate(row: DraftEffect, text: GameText) {
  return row.template ?? text.workshopEffects.templates[row.rule.type]
}

export function abilityTemplate(row: DraftAbility, text: GameText) {
  if (hasEffectRule(row)) return effectTemplate(row, text)
  if (row.kind === ABILITY_KIND.REPLACEMENT) return row.template ?? text.workshopEffects.exileText

  return row.template ?? text.workshopEffects.continuousEffects[row.effect].text
}

export type DescriptionPreview = { text: string; textParts?: RuleTextPart[]; error?: string }

function renderDescription(source: string, tokens: Record<string, string>, render: (source: string) => DescriptionPreview, text: GameText) {
  try {
    const expanded = source.replace(/\{([^{}]+)\}/g, (original, token: string) => {
      if (Object.hasOwn(tokens, token)) return tokens[token]
      if (Object.hasOwn(text.keywords, token)) return original

      throw new Error(`Unknown description token: ${original}`)
    })

    return { expanded, preview: render(expanded) }
  } catch (error) {
    return { expanded: '', preview: { text: '', error: error instanceof Error ? error.message : String(error) } }
  }
}

export function draftPreview(draft: CardDraft, text: GameText) {
  return abilityPreview(draft, draftCardDefinition(draft), text)
}

export function abilityPreview(draft: Pick<CardDraft, 'id' | 'name' | 'conditions' | 'abilities'> & Partial<Pick<CardDraft, 'effectText' | 'type'>>,
  rules: Parameters<typeof renderRuleText>[1], text: GameText) {
  const labels = text.workshopEffects
  const heroPower = draft.type === undefined
  const supportsContinuous = heroPower || draft.type === CARD_TYPES.UNIT
  const ids = new Set<string>()
  const choices: NonNullable<AbilityText['effects']> = {}

  function collectOptions(rule: CardEffect) {
    if (rule.type === EFFECT.CHOOSE_ONE && rule.choiceId) {
      choices[rule.choiceId] = { options: Object.fromEntries((rule.options ?? []).map((option, index) => [
        option.id, { name: String(option.name ?? labels.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1))) },
      ])) }
    }
    for (const group of [...rule.options ?? [], ...rule.branches ?? []]) group.effects.forEach(collectOptions)
  }
  const parts: RuleTextPart[] = draft.effectText ? [draft.effectText] : []
  const passive: RuleTextPart[][] = []
  const render = (source: string, location: string, usedKeywords?: Set<string>) =>
    renderRuleText(source, rules, text.keywords, location, usedKeywords)
  const describeConditions = (conditions: DraftCondition[] = []) => conditions.map((condition, index) =>
    renderDescription(conditionTemplate(condition, text), {
      side: labels.sides[condition.side!],
      min: String(condition.min),
      comparison: condition.not ? labels.below : labels.atLeast,
      stat: condition.stat ? statLabel(text, condition.stat) : '',
    }, source => render(source, `${draft.id}.conditions.${index}`), text))
  const joinConditions = (conditions: ReturnType<typeof describeConditions>) => conditions.map(item => item.expanded).filter(Boolean).join(', ')
  const append = (preview: DescriptionPreview, isContinuous = false) => {
    if (!preview.text) return

    const description = preview.textParts ?? [preview.text]

    if (heroPower && isContinuous) {
      passive.push(description)
      return
    }
    if (parts.length) parts.push(' ')

    parts.push(...description)
  }

  const conditions = describeConditions(draft.conditions)
  const conditionText = joinConditions(conditions)

  if (conditionText) append(render(labels.useConditionText.replace(CONDITIONS_PLACEHOLDER, () => conditionText), draft.id, ids))

  const rows = draft.abilities.map(row => {
    if (!hasEffectRule(row)) {
      const tokens: Record<string, string> = {}
      if (row.kind === ABILITY_KIND.CONTINUOUS) {
        tokens.side = labels.sides[row.side]
        tokens.type = text.cardFrame.types[row.type]
        tokens.amount = String(row.amount)
      }

      const { preview } = renderDescription(abilityTemplate(row, text), tokens, source => render(source, row.id, ids), text)

      if (supportsContinuous) append(preview, row.kind === ABILITY_KIND.CONTINUOUS)

      return { ...preview, conditions: [] }
    }
    const rule = row.rule
    collectOptions(rule)
    const effectConditions = describeConditions(rule.conditions)
    const condition = joinConditions(effectConditions)
    const tokens: Record<string, string> = {
      trigger: labels.triggers[rule.trigger!], condition: condition ? condition + ' ' : '',
      target: labels.targets[rule.target!] ?? '', card: text.cards[rule.cardId!]?.name ?? labels.any,
      zone: labels.zones[rule.zone!] ?? '', status: rule.status ? '{' + rule.status + '}' : '',
      to: labels.zones[rule.to!] ?? '', toCard: text.cards[rule.toCardId!]?.name ?? '',
      side: labels.sides[rule.side ?? EFFECT_SIDE.FRIENDLY], secondaryTarget: labels.targets[rule.secondaryTarget!] ?? '',
      tag: rule.tag && Object.hasOwn(text.keywords, rule.tag) ? '{' + rule.tag + '}' : text.cardFrame.tags[rule.tag!] ?? '',
    }

    for (const field of Object.values(EFFECT_FIELD)) {
      if (rule[field] !== undefined) tokens[field] = String(rule[field])
    }

    if (rule.type === EFFECT.SEARCH_CARD) {
      tokens[EFFECT_FIELD.AMOUNT] = String(rule.to === CARD_ZONE.BOARD ? 1 : rule.amount ?? 1)
    }

    const { preview } = renderDescription(effectTemplate(row, text), tokens, source => render(source, row.id, ids), text)

    if (row.kind === ABILITY_KIND.TRIGGERED || supportsContinuous) append(preview, row.kind === ABILITY_KIND.CONTINUOUS)

    return { ...preview, conditions: effectConditions.map(item => item.preview) }
  })

  const copy: AbilityText & { keywordIds: string[] } = {
    name: draft.name.trim() || text.workshop.newCard,
    text: parts.map(part => typeof part === 'string' ? part : part.name).join(''),
    textParts: parts,
    keywordIds: [...ids],
    effects: choices,
    ...(draft.type === CARD_TYPES.PROJECT && { project: { name: labels.projectGoal } }),
  }
  const conditionPreviews = conditions.map(item => item.preview)

  return {
    copy: appendPassiveAbilities(copy, passive, text.keywords),
    rows,
    conditions: conditionPreviews,
    valid: conditionPreviews.every(condition => !condition.error)
      && rows.every(row => !row.error && row.conditions.every(condition => !condition.error)),
  }
}
