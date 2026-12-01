import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { Strategy } from '../../game/ai/strategy.ts'

export const profileFiles = readJsonFiles<Strategy>(import.meta.dirname, 'profiles/*.json')
