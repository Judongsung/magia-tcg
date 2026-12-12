import { profileFiles } from '#ai-profile-files'
import { DEFAULT_AI_STRATEGY } from '../../constants/battle/ai.ts'

export interface Strategy {
  // Optional weight for board attack that survives a single opposing trade. Missing or zero is neutral.
  tempo?: number
  synergy?: number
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

const PROFILE_PATH_PREFIX = './profiles/'
const PROFILE_EXTENSION = '.json'
const strategies = new Map(Object.entries(profileFiles).map(([path, profile]) => {
  const id = path.slice(PROFILE_PATH_PREFIX.length, -PROFILE_EXTENSION.length)

  return [id, profile]
}))

export function strategyFor(deckId: string): Strategy {
  return strategies.get(deckId) ?? DEFAULT_AI_STRATEGY
}
