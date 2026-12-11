import { join } from 'node:path'
import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { Strategy } from '../../game/ai/strategy.ts'

export const profileFiles = readJsonFiles<Strategy>(join(import.meta.dirname, '../../data/ai'), 'profiles/*.json')
