import { RESOLUTION_STEP, TURN_STEP } from '../../../constants/battle/events.ts'
import type { BattleState, PlayerIndex, ResolutionStep } from '../types.ts'

type TurnStep = Extract<ResolutionStep, { kind: typeof RESOLUTION_STEP.TURN }>

export function publishTurnStart(state: BattleState, owner: PlayerIndex) {
  const player = state.players[owner]
  const scheduled = player.nextTurnStartEffects ?? []
  const step = (phase: TurnStep['phase']): TurnStep => ({ kind: RESOLUTION_STEP.TURN, owner, phase })

  // Capture only reservations from before this turn. Each phase reads the live board when it resolves.
  delete player.nextTurnStartEffects
  state.actionSteps.unshift(
    step(TURN_STEP.RETURN),
    step(TURN_STEP.POISON),
    step(TURN_STEP.BOARD_START),
    ...scheduled,
    step(TURN_STEP.FORCED),
    step(TURN_STEP.DRAW),
    step(TURN_STEP.FORCED),
  )
}
