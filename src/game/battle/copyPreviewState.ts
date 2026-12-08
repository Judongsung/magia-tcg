import type { BattleState } from './types.ts'

const PROTOTYPE_KEY = '__proto__'

function copyObject(source: object, copies: Map<object, object>, fieldName: string): object {
  const existing = copies.get(source)

  if (existing) return existing

  const array = Array.isArray(source)
  const prototype = Object.getPrototypeOf(source)

  if (!array && prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`Unsupported battle preview field '${fieldName}': ${prototype.constructor?.name ?? 'non-plain object'}`)
  }

  const copy = (array ? new Array(source.length) : {}) as Record<string, unknown>
  copies.set(source, copy)

  for (const key of Object.keys(source)) {
    const value = (source as Record<string, unknown>)[key]
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new TypeError(`Unsupported battle preview field '${key}': ${typeof value}`)
    }

    const field = value !== null && typeof value === 'object' ? copyObject(value, copies, key) : value

    if (key === PROTOTYPE_KEY) {
      Object.defineProperty(copy, key, { value: field, writable: true, configurable: true, enumerable: true })
    } else {
      copy[key] = field
    }
  }

  return copy
}

export function copyPreviewState(state: BattleState): BattleState {
  return copyWithCatalog(state, value => copyObject(value, new Map(), 'BattleState') as BattleState)
}

export function cloneBattleState(state: BattleState): BattleState {
  return copyWithCatalog(state, structuredClone)
}

function copyWithCatalog(state: BattleState, clone: (state: BattleState) => BattleState): BattleState {
  if (!state.customCards) return clone(state)

  const { customCards, ...position } = state

  return Object.assign(clone(position), { customCards })
}
