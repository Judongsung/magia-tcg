import type { HeroFile } from './index.ts'

export const heroFiles = import.meta.glob<HeroFile>('./*.json', { eager: true, import: 'default' })
