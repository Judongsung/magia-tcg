import { BATTLE_VALUE } from '../constants/battle/values.ts'
import { BATTLE_RULES } from '../constants/battle/rules.ts'
import { MECHANICS } from '../constants/battle/mechanics.ts'
import { officialCardsById } from '../catalog/cards/index.ts'
import { baseUnitStats, type CardDefinition, type CardEffect } from '../game/cards/definition.ts'
import { isTaggedDamageMultiplier } from '../game/cards/resultReferences.ts'
import type { HeroPowerDefinition } from '../game/heroes/definition.ts'
import type { AbilityText, GameText, RuleTextPart } from './types.ts'

const TEMPLATE_ROOT = {
  RULES: 'rules',
  BATTLE: 'battle',
  CARDS: 'cards',
  SUMMON_STATS: 'summonStats',
} as const

const COMBAT_FORMATS = [BATTLE_VALUE.EFFECT_DAMAGE, BATTLE_VALUE.BUFF_ATTACK, BATTLE_VALUE.BUFF_HEALTH] as const
type CombatFormat = typeof COMBAT_FORMATS[number]
export type CombatNumberFormatters = Record<CombatFormat, (base: number) => number> & {
  summonStats: (card: CardDefinition, effect: CardEffect) => ReturnType<typeof baseUnitStats>
}

export const CARD_FORMAT = 'card'
type TextLookup = {
  keywords: GameText['keywords']
  cards: Record<string, { name: string }>
  cardDefinitions?: ReadonlyMap<string, CardDefinition>
}

const ABSOLUTE_FORMAT = 'abs'
const PASSIVE_ABILITY_KEYWORD = 'passiveAbility'

type Rules = CardDefinition | HeroPowerDefinition | undefined

function ruleField(path: string, rules: Rules, location: string, cardDefinitions: ReadonlyMap<string, CardDefinition>,
  formatters?: CombatNumberFormatters): unknown {
  const parts = path.split('.')
  let value: unknown = rules

  const settingsPath = parts[0] === TEMPLATE_ROOT.RULES || parts[0] === TEMPLATE_ROOT.BATTLE

  if (parts[0] === TEMPLATE_ROOT.RULES) {
    parts.shift()
    value = MECHANICS
  } else if (parts[0] === TEMPLATE_ROOT.BATTLE) {
    parts.shift()
    value = BATTLE_RULES
  } else if (parts[0] === TEMPLATE_ROOT.CARDS) {
    parts.shift()
    const cardId = parts.shift() ?? ''
    value = parts.length ? cardDefinitions.get(cardId) : cardId
  }

  for (const field of parts) {
    // Translation paths keep their data-style names when referring to a tuning constant.
    const part = settingsPath ? field.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase() : field

    if (value && typeof value === 'object' && Object.hasOwn(value, part)) {
      value = (value as Record<string, unknown>)[part]
    } else if (part === TEMPLATE_ROOT.SUMMON_STATS) {
      const effect = value as CardEffect | undefined
      const summoned = effect?.cardId && cardDefinitions.get(effect.cardId)

      if (!effect || !summoned) throw new Error(`Missing summoned card for {${path}} at ${location}`)

      value = formatters ? formatters.summonStats(summoned, effect) : baseUnitStats(summoned, effect.summonTransform)
    } else if (Array.isArray(value)) {
      const matches = value.filter(item => item?.id === part || item?.type === part)

      if (matches.length !== 1) throw new Error(`Missing or ambiguous field {${path}} at ${location}`)
      value = matches[0]
    } else {
      throw new Error(`Unknown field {${path}} at ${location}`)
    }
  }

  return value
}

function numericField(path: string, read: (path: string) => unknown, location: string) {
  const value = read(path)

  if (isTaggedDamageMultiplier(value)) return value.base
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Expected number {${path}} at ${location}`)

  return value
}

function numericExpression(expression: string, read: (path: string) => unknown, location: string) {
  const [path, operator, operand, ...rest] = expression.trim().split(/\s+/)
  const value = numericField(path, read, location)

  if (!operator) return value
  if (!operand || rest.length || (operator !== '+' && operator !== '-')) {
    throw new Error(`Invalid expression {${expression}} at ${location}`)
  }

  const delta = /^\d+$/.test(operand) ? Number(operand) : numericField(operand, read, location)

  return operator === '+' ? value + delta : value - delta
}

export function renderRuleText(source: string, rules: Rules, { keywords, cards, cardDefinitions = officialCardsById }: TextLookup,
  location: string, ids?: Set<string>, formatters?: CombatNumberFormatters) {
  const parts: RuleTextPart[] = []
  const read = (path: string) => ruleField(path, rules, location, cardDefinitions, formatters)
  let cursor = 0

  for (const match of source.matchAll(/\{([^{}:]+)(?::([^{}]+))?\}/g)) {
    const [, key, format] = match
    const start = match.index

    if (start > cursor) parts.push(source.slice(cursor, start))
    cursor = start + match[0].length

    if (!format && Object.hasOwn(keywords, key)) {
      ids?.add(key)
      parts.push({ keywordId: key, name: keywords[key].name })
      continue
    }

    if (format === CARD_FORMAT) {
      const cardId = read(key)

      if (typeof cardId !== 'string' || !Object.hasOwn(cards, cardId)) throw new Error(`Unknown card reference {${key}:card} at ${location}`)
      parts.push({ cardId, name: `‘${cards[cardId].name}’` })
      continue
    }

    const combat = COMBAT_FORMATS.find(candidate => candidate === format)

    if (format && format !== ABSOLUTE_FORMAT && !combat) throw new Error(`Unknown number format ${format} at ${location}`)

    const values = key.split(',').map(expression => {
      const value = numericExpression(expression, read, location)

      if (combat && formatters) return formatters[combat](value)

      return format === ABSOLUTE_FORMAT ? Math.abs(value) : value
    })

    parts.push(values.every(value => value === values[0]) ? String(values[0]) : values.join('/'))
  }

  if (cursor < source.length) parts.push(source.slice(cursor))

  const text = parts.map(part => typeof part === 'string' ? part : part.name).join('')

  if (/[{}]/.test(text)) throw new Error(`Malformed template at ${location}: ${source}`)

  return parts.some(part => typeof part !== 'string') ? { text, textParts: parts } : { text }
}

export function appendPassiveAbilities<T extends AbilityText>(
  active: T, passive: RuleTextPart[][], keywords: GameText['keywords'],
): T {
  if (!passive.length) return active

  const label = { keywordId: PASSIVE_ABILITY_KEYWORD, name: keywords[PASSIVE_ABILITY_KEYWORD].name }
  const textParts = active.text ? [...(active.textParts ?? [active.text])] : []

  for (const description of passive) {
    if (textParts.length) textParts.push('\n')
    textParts.push(label, ': ', ...description)
  }

  return { ...active, textParts, text: textParts.map(part => typeof part === 'string' ? part : part.name).join('') }
}

export function resolveAbilityText<T extends AbilityText>(template: T, rules: Rules, lookup: TextLookup, ownerId: string, formatters?: CombatNumberFormatters) {
  const copy = structuredClone(template)
  const ids = new Set<string>()
  const render = (source: string, field: string) => renderRuleText(source, rules, lookup, `${ownerId}.${field}`, ids, formatters)

  Object.assign(copy, render(copy.text, 'text'))
  for (const [key, effect] of Object.entries(copy.effects ?? {})) {
    if (effect.text !== undefined) Object.assign(effect, render(effect.text, `effects.${key}.text`))
    for (const [id, option] of Object.entries(effect.options ?? {})) {
      const field = `effects.${key}.options.${id}`
      const name = render(option.name, field + '.name')

      option.name = name.text
      if (name.textParts) option.nameParts = name.textParts
      if (option.text !== undefined) Object.assign(option, render(option.text, field + '.text'))
    }
  }

  return { ...copy, keywordIds: [...ids] }
}
