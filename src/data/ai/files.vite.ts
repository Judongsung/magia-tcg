import type { Strategy } from '../../game/ai/strategy.ts'

export const profileFiles = import.meta.glob<Strategy>('./profiles/*.json', { eager: true, import: 'default' })
