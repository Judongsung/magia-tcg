export const AI_SIMULATION_ENDPOINT = '/__dev/ai-simulation'
export const AI_SIMULATION_HISTORY_ENDPOINT = `${AI_SIMULATION_ENDPOINT}/history`
export const SIMULATION_HISTORY_ID_PARAM = 'id'
export const FIRST = { BOTH: 'both', TARGET: 'target', OPPONENT: 'opponent' } as const
export const SIMULATION_COMMAND = { START: 'start', STOP: 'stop' } as const
export const SIMULATION_STATUS = {
  RUNNING: 'running', STOPPING: 'stopping', COMPLETE: 'complete', STOPPED: 'stopped', FAILED: 'failed', PARTIAL: 'partial',
} as const
export const SIMULATION_MESSAGE = { LOG: 'log', MATCH: 'match', DONE: 'done' } as const
export const SIMULATION_OUTCOME = { WIN: 'win', LOSS: 'loss', DRAW: 'draw', FAILURE: 'failure' } as const
export const SIMULATION_SEED_STRIDE = 9973
export const DEFAULT_SIMULATION_SEEDS = Array.from({ length: 10 }, (_, index) => 44 + SIMULATION_SEED_STRIDE * index)
export const QUICK_SIMULATION_SEEDS = DEFAULT_SIMULATION_SEEDS.slice(0, 1)
export const MAX_SIMULATION_SEEDS = 100
