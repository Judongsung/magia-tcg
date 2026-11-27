import { readJsonFiles } from '../readJsonFiles.node.ts'
import type { HeroFile } from './index.ts'

export const heroFiles = readJsonFiles<HeroFile>(import.meta.dirname, '*.json')
