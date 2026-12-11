import type { Strategy } from '../../game/ai/strategy.ts'

export const profileFiles = import.meta.glob<Strategy>('./profiles/*.json', { base: '../../data/ai', eager: true, import: 'default' })
