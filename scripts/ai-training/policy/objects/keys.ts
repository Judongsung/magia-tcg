// Shared target names are local variables. Their spelling has no game meaning.
const TARGET_KEYS = new Set(['targetKey', 'secondaryTargetKey', 'requiresTargetKey'])
export const OMITTED_FIELDS = new Set(['textKey', 'discoveryOrder', 'catalogOrder', 'aiScore', 'opponentOnly'])

export function targetBindings() {
  const numbers = new Map<string, number>()

  return (key: string, value: unknown) => {
    if (typeof value !== 'string' || !TARGET_KEYS.has(key)) return
    if (!numbers.has(value)) numbers.set(value, numbers.size + 1)

    return numbers.get(value)
  }
}
