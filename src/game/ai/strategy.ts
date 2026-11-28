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
const BALANCED: Strategy = {
  aggression: 0.5, control: 0.5, engine: 0.5, resource: 0.5, swarm: 0.4, preservation: 0.5,
  mulligan: { keepIds: [], softKeepIds: [], coreIds: [], maxKeepCost: 3 },
}

export function strategyFor(deckId: string): Strategy {
  return strategies[deckId] ?? BALANCED
}
