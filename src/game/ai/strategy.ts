import { DEFAULT_AI_STRATEGY } from '../../constants/battle/ai.ts'
import profiles from '../../data/ai/strategies.json' with { type: 'json' }

export interface Strategy {
  aggression: number
  control: number
  engine: number
  resource: number
  swarm: number
  preservation: number
  mulligan: {
    keepIds: string[]
    softKeepIds: string[]
    coreIds: string[]
    maxKeepCost: number
    keepCore?: boolean
    equipmentNeedsHost?: boolean
    comboGroups?: { enablers: string[]; payoffs: string[] }[]
  }
}

const strategies: Record<string, Strategy> = profiles

export function strategyFor(deckId: string): Strategy {
  return strategies[deckId] ?? DEFAULT_AI_STRATEGY
}
