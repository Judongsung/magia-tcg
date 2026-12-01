export const NONZERO_SEED = 0x6d2b79f5
const UINT32_RANGE = 0x100000000

export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

export function isValidSeed(seed: number) {
  return Number.isInteger(seed) && seed >= 0 && seed < UINT32_RANGE
}

// xorshift32, shared by every roll in a match to preserve the original seed sequence.
export function randomIndex(state: { randomState: number }, count: number) {
  let value = state.randomState

  value ^= value << 13
  value ^= value >>> 17
  value ^= value << 5
  state.randomState = value >>> 0

  return Math.floor(state.randomState / UINT32_RANGE * count)
}

export function randomChoiceIndex(state: { randomState: number }, count: bigint) {
  if (count <= BigInt(Number.MAX_SAFE_INTEGER)) return BigInt(randomIndex(state, Number(count)))

  const roll = randomIndex(state, UINT32_RANGE)

  return BigInt(roll) * count / BigInt(UINT32_RANGE)
}

export function shuffle<T>(state: { randomState: number }, pile: T[]) {
  for (let i = pile.length - 1; i > 0; i--) {
    const j = randomIndex(state, i + 1)
    const card = pile[i]

    pile[i] = pile[j]
    pile[j] = card
  }
}
