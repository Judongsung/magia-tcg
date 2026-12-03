import { useEffect, useEffectEvent } from 'react'
import { AI_SETTINGS } from '../../../constants/battle/ai.ts'
import { BATTLE_PHASE } from '../../../constants/battle/rules.ts'
import { decisionOwner } from '../../../game/ai/search.ts'
import { chooseDefaultAction, decisionBudget } from '../../../game/ai/gameplay.ts'
import type { DeckDifficulty } from '../../../constants/decks.ts'
import { resolveBattleAction, type BattleResolution } from './battleResolution.ts'
import type { BattleState } from '../../../game/battle/types.ts'

export function useOpponentTurn(state: BattleState, difficulty: DeckDifficulty | undefined, animating: boolean, commit: (resolution: BattleResolution) => void) {
  const play = useEffectEvent(() => {
    const action = chooseDefaultAction(state, 1, undefined, decisionBudget(difficulty))

    if (!action) throw new Error('Opponent has no legal decision')

    commit(resolveBattleAction(state, 1, action))
  })

  useEffect(() => {
    if (animating || state.phase !== BATTLE_PHASE.PLAYING || decisionOwner(state) !== 1) return

    const timer = window.setTimeout(play, AI_SETTINGS.ACTION_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [state, animating])
}
