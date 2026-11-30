import { ADVENTURE_STEP, REST_OFFER_COUNT } from '../../constants/adventure.ts'
import { shuffle } from '../battle/random.ts'
import type { AdventureRewards } from './rewards.ts'

export function limitRestOffer(run: AdventureRewards): AdventureRewards {
  const { step } = run

  if (step.kind !== ADVENTURE_STEP.REST || step.options.length <= REST_OFFER_COUNT) return run

  const next = { ...run }
  const options = [...step.options]

  shuffle(next, options)
  next.step = { ...step, options: options.slice(0, REST_OFFER_COUNT) }

  return next
}
