import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { ChallengeDefinition } from '../../game/challenges/definition.ts'

export const challengeFiles = readJsonFiles<ChallengeDefinition>(import.meta.dirname, '*.json')
