import { join } from 'node:path'
import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { ChallengeDefinition } from '../../game/challenges/definition.ts'

export const challengeFiles = readJsonFiles<ChallengeDefinition>(join(import.meta.dirname, '../../data/challenges'), '*.json')
