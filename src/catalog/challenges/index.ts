import { challengeFiles } from '#challenge-files'
import type { ChallengeDefinition } from '../../game/challenges/definition.ts'
import { orderedCatalog } from '../orderedCatalog.ts'

export const challenges = orderedCatalog<ChallengeDefinition>(challengeFiles)

export function getChallenge(id: string) {
  const challenge = challenges.find(entry => entry.id === id)

  if (!challenge) throw new Error(`Unknown challenge: ${id}`)

  return challenge
}
