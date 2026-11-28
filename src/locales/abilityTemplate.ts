import { BATTLE_RULES } from '../constants/battle.ts'
import { MECHANICS } from '../constants/battleMechanics.ts'
import { cardsById } from '../data/cards/index.ts'
import type { CardDefinition } from '../game/cards/definition.ts'
import type { HeroDefinition } from '../game/heroes/definition.ts'
import type { AbilityText, GameText } from './types.ts'

type Rules = CardDefinition | HeroDefinition['power'] | undefined

function numericField(path: string, rules: Rules, location: string): number {
  const parts = path.split('.')
  let value: unknown = rules

  if (parts[0] === 'rules') {
    parts.shift()
    value = MECHANICS
  } else if (parts[0] === 'battle') {
    parts.shift()
    value = BATTLE_RULES
  } else if (parts[0] === 'cards') {
    parts.shift()
    value = cardsById.get(parts.shift() ?? '')
  }

  for (const part of parts) {
    if (value && typeof value === 'object' && Object.hasOwn(value, part)) {
      value = (value as Record<string, unknown>)[part]
    } else if (Array.isArray(value)) {
      const matches = value.filter(item => item?.id === part || item?.type === part)
      if (matches.length !== 1) throw new Error(`Missing or ambiguous field {${path}} at ${location}`)
      value = matches[0]
    } else {
      throw new Error(`Unknown field {${path}} at ${location}`)
    }
  }

  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Expected number {${path}} at ${location}`)

  return value
}

function numericExpression(expression: string, rules: Rules, location: string) {
  const [path, operator, operand, ...rest] = expression.trim().split(/\s+/)
  const value = numericField(path, rules, location)

  if (!operator) return value
  if (!operand || rest.length || (operator !== '+' && operator !== '-')) {
    throw new Error(`Invalid expression {${expression}} at ${location}`)
  }

  const delta = /^\d+$/.test(operand) ? Number(operand) : numericField(operand, rules, location)

  return operator === '+' ? value + delta : value - delta
}

export function renderRuleText(source: string, rules: Rules, keywords: GameText['keywords'], location: string, ids?: Set<string>) {
  const result = source.replace(/\{([^{}:]+)(?::([^{}]+))?\}/g, (_, key: string, format?: string) => {
    if (!format && Object.hasOwn(keywords, key)) {
      ids?.add(key)

      return keywords[key].name
    }

    if (format && format !== 'abs') throw new Error(`Unknown number format ${format} at ${location}`)

    const values = key.split(',').map(expression => {
      const value = numericExpression(expression, rules, location)

      return format === 'abs' ? Math.abs(value) : value
    })

    return values.every(value => value === values[0]) ? String(values[0]) : values.join('/')
  })

  if (/[{}]/.test(result)) throw new Error(`Malformed template at ${location}: ${source}`)

  return result
}

export function resolveAbilityText<T extends AbilityText>(template: T, rules: Rules, keywords: GameText['keywords'], ownerId: string) {
  const copy = structuredClone(template)
  const ids = new Set<string>()
  const render = (source: string, field: string) => renderRuleText(source, rules, keywords, `${ownerId}.${field}`, ids)

  copy.text = render(copy.text, 'text')
  for (const [key, effect] of Object.entries(copy.effects ?? {})) {
    if (effect.text !== undefined) effect.text = render(effect.text, `effects.${key}.text`)
    for (const [id, option] of Object.entries(effect.options ?? {})) {
      const field = `effects.${key}.options.${id}`
      option.name = render(option.name, field + '.name')
      if (option.text !== undefined) option.text = render(option.text, field + '.text')
    }
  }

  return { ...copy, keywordIds: [...ids] }
}
