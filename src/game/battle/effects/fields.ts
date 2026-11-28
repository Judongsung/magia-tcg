import type { CardEffect } from '../../cards/definition.ts'

export function hasOnlyFields(effect: CardEffect, ...fields: string[]) {
  const allowed = ['type', 'trigger', 'textKey', ...fields]

  return Object.keys(effect).every(key => allowed.includes(key))
}

export function optionalCount(value: unknown, minimum = 0) {
  return value === undefined || (typeof value === 'number' && Number.isInteger(value) && value >= minimum)
}
