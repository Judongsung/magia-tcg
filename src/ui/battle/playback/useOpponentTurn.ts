import { useEffect, useEffectEvent } from 'react'
import { AI_SETTINGS } from '../../../constants/battle/ai.ts'
import { BATTLE_PHASE } from '../../../constants/battle/rules.ts'
import { chooseStandardAction, decisionOwner } from '../../../game/ai/standard.ts'
import { applyBattleAction } from '../../../game/battle/index.ts'
import type { BattleState } from '../../../game/battle/types.ts'

export function useOpponentTurn(state: BattleState, animating: boolean, commit: (next: BattleState) => void) {
  const play = useEffectEvent(() => {
    const action = chooseStandardAction(state, 1)

    if (!action) throw new Error('Opponent has no legal decision')

    commit(applyBattleAction(state, 1, action))
  })

  useEffect(() => {
    if (animating || state.phase !== BATTLE_PHASE.PLAYING || decisionOwner(state) !== 1) return

    const timer = window.setTimeout(play, AI_SETTINGS.ACTION_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [state, animating])
}
