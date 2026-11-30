import { BATTLE_END_REASON, BATTLE_PHASE } from '../../constants/battle/rules.ts'
import type { BattleState } from './types.ts'

type HeroDefeatReason = typeof BATTLE_END_REASON.HERO_DEFEATED | typeof BATTLE_END_REASON.FATIGUE

export function checkHeroDefeats(state: BattleState, reason: HeroDefeatReason = BATTLE_END_REASON.HERO_DEFEATED) {
  const firstDefeated = state.players[0].health <= 0
  const secondDefeated = state.players[1].health <= 0

  if (state.result || (!firstDefeated && !secondDefeated)) return

  state.phase = BATTLE_PHASE.FINISHED
  state.result = firstDefeated && secondDefeated
    ? { winner: null, reason: BATTLE_END_REASON.SIMULTANEOUS_DEFEAT }
    : { winner: firstDefeated ? 1 : 0, reason }
}
