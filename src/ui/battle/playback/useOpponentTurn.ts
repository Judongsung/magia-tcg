import { useEffect, useEffectEvent } from 'react'
import { AI_SETTINGS } from '../../../constants/battle/ai.ts'
import { BATTLE_PHASE } from '../../../constants/battle/rules.ts'
import { chooseStandardAction, decisionOwner } from '../../../game/ai/strategies/standard.ts'
import { resolveBattleAction, type BattleResolution } from './battleResolution.ts'
import type { BattleState } from '../../../game/battle/types.ts'

export function useOpponentTurn(state: BattleState, animating: boolean, commit: (resolution: BattleResolution) => void) {
  const play = useEffectEvent(() => {
    const action = chooseStandardAction(state, 1)

    if (!action) throw new Error('Opponent has no legal decision')

    commit(resolveBattleAction(state, 1, action))
  })

  useEffect(() => {
    if (animating || state.phase !== BATTLE_PHASE.PLAYING || decisionOwner(state) !== 1) return

    const timer = window.setTimeout(play, AI_SETTINGS.ACTION_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [state, animating])
}
