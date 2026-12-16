import { BATTLE_FIELD } from '../../../src/constants/battle/rules.ts'
import type { ChoicePlan } from '../../../src/game/battle/resolution/choicePlan.ts'
import type { Candidate } from './actions.ts'

type Node = NonNullable<ChoicePlan>

export function selectionCount({ action, displays }: Candidate) {
  if (!displays || !(BATTLE_FIELD.CHOICES in action) || !action.choices) return
  let multiple
  let count: number | undefined
  for (const [key, display] of displays) {
    if (!display?.multiple) continue
    multiple ??= display.multiple
    if (display.multiple !== multiple) break
    count = (count ?? 0) + Number(typeof action.choices[key] === 'number')
  }

  return count
}

// Count suffixes in the shared choice graph, without enumerating subsets. A later
// target or option contributes to the number of paths, not the first selection's size.
export function countSample(plan: ChoicePlan, placements: number, limit: number) {
  const multiple = plan?.branches[0]?.choice?.[2]?.multiple
  if (!plan || !multiple) return
  const memo = new Map<Node, bigint[]>()

  function counts(node: Node): bigint[] {
    const cached = memo.get(node)
    if (cached) return cached
    if (node.branches[0]?.choice?.[2]?.multiple !== multiple) return [node.count]

    const bins: bigint[] = []
    for (const { choice, next } of node.branches) {
      const take = Number(typeof choice?.[1] === 'number')
      counts(next).forEach((amount, n) => { bins[n + take] = (bins[n + take] ?? 0n) + amount })
    }
    memo.set(node, bins)

    return bins
  }

  // Translate a rank inside a count bucket back to the original choice-plan index.
  function indexOf(node: Node, picks: number, rank: bigint): bigint {
    if (node.branches[0]?.choice?.[2]?.multiple !== multiple) return rank
    let offset = 0n
    for (const { choice, next } of node.branches) {
      const remaining = picks - Number(typeof choice?.[1] === 'number')
      const size = counts(next)[remaining] ?? 0n
      if (rank < size) return offset + indexOf(next, remaining, rank)
      rank -= size
      offset += next.count
    }
    throw new Error('Invalid multiple selection rank')
  }

  const sizes = counts(plan)
  const buckets = sizes.flatMap((size, picks) => size ? [picks] : [])
  if (buckets.length < 2) return

  const result: bigint[] = []
  const width = BigInt(placements)
  for (let slot = 0; slot < placements && slot < limit; slot++) {
    const quota = Math.ceil((limit - slot) / placements)
    const allocated = new Map<number, number>()
    // Rotate the starting bucket so slots do not all omit the same counts.
    let cursor = Math.floor(slot * buckets.length / placements)
    for (let i = 0; i < quota;) {
      const picks = buckets[cursor++ % buckets.length]
      const used = allocated.get(picks) ?? 0
      if (BigInt(used) >= sizes[picks]) continue
      allocated.set(picks, used + 1)
      i++
    }
    for (const [picks, amount] of allocated) {
      for (let i = 0; i < amount; i++) {
        const rank = BigInt(2 * i + 1) * sizes[picks] / BigInt(2 * amount)
        result.push(indexOf(plan, picks, rank) * width + BigInt(slot))
      }
    }
  }

  return result.sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
}
