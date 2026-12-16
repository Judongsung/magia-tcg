import assert from 'node:assert/strict'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { SIMULATION_SEED_STRIDE } from '../../../src/constants/aiSimulation.ts'
import { shuffle } from '../../../src/game/battle/random.ts'
import { splitForSeed } from '../extract.ts'
import { GROUP, type Arm, type Member } from './pool.ts'

export const BUDGET = { PILOT: 240, FULL: 3840 } as const
export const SCHEDULE_FILE = 'schedule.json'
const SEED = 1452837011
const VALIDATION_RATIO = 8
const PERCENT = 100
const OFFICIAL = 40
const VARIANT = 30
const LINKED = 20

function participants(pool: Member[], games: number, seed: number) {
  const rng = { randomState: seed }
  const ids: string[] = []
  const mixed = pool.some(member => member.group === GROUP.LINKED)
  const varied = pool.some(member => member.group === GROUP.VARIANT)
  const official = varied ? games * OFFICIAL / PERCENT : games
  const variants = mixed ? games * VARIANT / PERCENT : games - official
  const linked = mixed ? games * LINKED / PERCENT : 0
  const quota = { [GROUP.OFFICIAL]: official, [GROUP.VARIANT]: variants, [GROUP.LINKED]: linked,
    [GROUP.RANDOM]: games - official - variants - linked }

  for (const group of Object.values(GROUP)) {
    const members = pool.filter(item => item.group === group).map(item => item.deck.id)
    const count = quota[group]
    if (!count) continue
    assert.ok(members.length && Number.isInteger(count))
    shuffle(rng, members)
    for (let i = 0; i < count; i++) ids.push(members[i % members.length])
  }
  assert.equal(ids.length, games)

  // Each pair plays twice with the same seed, once per starting side.
  shuffle(rng, ids)
  for (let i = 0; i < ids.length; i += 2) {
    if (ids[i] !== ids[i + 1]) continue
    const j = ids.findIndex((id, index) => index !== i && id !== ids[i] && ids[index ^ 1] !== ids[i])
    assert.ok(j >= 0)
    const swap = ids[j]
    ids[j] = ids[i]
    ids[i] = swap
  }

  return ids
}

export function trainingSchedule(arm: Arm, pool: Member[], reference: Member[], games: number, firstSeed = SEED) {
  const schedule = []
  let seed = firstSeed
  for (const split of Object.values(TRAINING_SPLIT)) {
    const train = split === TRAINING_SPLIT.TRAIN
    const ids = participants(train ? pool : reference, train ? games : games / VALIDATION_RATIO, seed)
    if (train) assert.equal(new Set(ids).size, pool.length, 'Budget too small for arm ' + arm)

    for (let i = 0; i < ids.length; i += 2) {
      while (splitForSeed(seed) !== split) seed += SIMULATION_SEED_STRIDE
      const deckIds: [string, string] = [ids[i], ids[i + 1]]
      assert.notEqual(...deckIds)
      schedule.push({ split, deckIds, seed })
      seed += SIMULATION_SEED_STRIDE
    }
  }

  return schedule
}
