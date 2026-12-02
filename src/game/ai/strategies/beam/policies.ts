import { SEARCH_POLICY } from '../../../../constants/battle/ai.ts'
import { directAttackPressure } from '../../directAttackPressure.ts'
import { evaluatePosition } from '../../evaluate.ts'
import { BASIC_BEAM, COMBINED_BEAM, TAUNT_FINISH_BEAM, type BeamPolicy } from './config.ts'
import { publicReplyPenalty } from './reply.ts'
import { handUnlockValue } from './unlocks.ts'

const scoreReply: NonNullable<BeamPolicy['reply']> = (state, owner, budget, allowance, profile, weights) =>
  publicReplyPenalty(state, owner, budget, allowance, next => evaluatePosition(next, owner, profile, weights, directAttackPressure))

export const BEAM_POLICIES = {
  [SEARCH_POLICY.BEAM]: BASIC_BEAM,
  [SEARCH_POLICY.FOLLOWUPS]: { ...BASIC_BEAM, followups: COMBINED_BEAM.followups },
  [SEARCH_POLICY.SAMPLING]: { ...BASIC_BEAM, sampler: COMBINED_BEAM.sampler },
  [SEARCH_POLICY.COMBINED]: COMBINED_BEAM,
  [SEARCH_POLICY.TAUNT_FINISH]: TAUNT_FINISH_BEAM,
  [SEARCH_POLICY.REPLY]: { ...COMBINED_BEAM, reply: scoreReply },
  [SEARCH_POLICY.UNLOCK]: { ...COMBINED_BEAM, unlock: handUnlockValue },
} satisfies Record<string, BeamPolicy>

export type { BeamPolicy } from './config.ts'
