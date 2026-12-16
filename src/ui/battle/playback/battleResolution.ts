import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { chooseMulligan } from '../../../game/ai/mulligan.ts'
import { battleCards } from '../../../game/battle/cards/cardCatalog.ts'
import { applyBattleAction } from '../../../game/battle/index.ts'
import type { BattleAction, BattleState, PlayerIndex } from '../../../game/battle/types.ts'
import type { RecordedInput } from '../../../storage/battle/human.ts'

export interface BattleResolution {
  next: BattleState
  checkpoints: { state: BattleState; drawnInstanceId?: number }[]
  inputs?: RecordedInput[]
}

export function resolveBattleAction(state: BattleState, owner: PlayerIndex, action: BattleAction): BattleResolution {
  const checkpoints: BattleResolution['checkpoints'] = []
  const next = applyBattleAction(state, owner, action, (snapshot, drawnInstanceId) => {
    checkpoints.push({ state: snapshot, drawnInstanceId })
  })

  if (import.meta.env?.PROD) return { next, checkpoints }

  return { next, checkpoints, inputs: [{ owner, turn: state.turn, action }] }
}

export function combineResolutions(first: BattleResolution, second: BattleResolution): BattleResolution {
  const combined: BattleResolution = { next: second.next, checkpoints: [...first.checkpoints, ...second.checkpoints] }
  if (first.inputs && second.inputs) combined.inputs = [...first.inputs, ...second.inputs]

  return combined
}

export function resolveMulligan(state: BattleState, action: BattleAction): BattleResolution {
  const confirmed = resolveBattleAction(state, PLAYER_INDEX.PLAYER, action)
  const choice = chooseMulligan(confirmed.next.players[PLAYER_INDEX.OPPONENT], battleCards(state))
  const opponent = resolveBattleAction(confirmed.next, PLAYER_INDEX.OPPONENT, choice)

  return combineResolutions(confirmed, opponent)
}
