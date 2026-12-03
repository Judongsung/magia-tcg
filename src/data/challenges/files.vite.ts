import type { ChallengeDefinition } from '../../game/challenges/definition.ts'

export const challengeFiles = import.meta.glob<ChallengeDefinition>('./*.json', { eager: true, import: 'default' })
