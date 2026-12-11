import type { ChallengeDefinition } from '../../game/challenges/definition.ts'

export const challengeFiles = import.meta.glob<ChallengeDefinition>('./*.json', { base: '../../data/challenges', eager: true, import: 'default' })
