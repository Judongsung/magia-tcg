import { useEffect, useEffectEvent } from 'react'
import { AI_SETTINGS } from '../../../constants/battle/ai.ts'
import { BATTLE_PHASE, PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { decisionOwner } from '../../../game/ai/search.ts'
import { chooseDefaultAction, decisionBudget } from '../../../game/ai/gameplay.ts'
import type { DeckDifficulty } from '../../../constants/decks.ts'
import { resolveBattleAction, type BattleResolution } from './battleResolution.ts'
import type { BattleState } from '../../../game/battle/types.ts'

const chooseOpponentAction = import.meta.env.DEV
  ? await import('../../development/opponentPolicy.ts').then(module => module.loadOpponentPolicy())
  : chooseDefaultAction

export function useOpponentTurn(state: BattleState, difficulty: DeckDifficulty | undefined, animating: boolean, commit: (resolution: BattleResolution) => void) {
  const play = useEffectEvent(() => {
    const action = chooseOpponentAction(state, PLAYER_INDEX.OPPONENT, undefined, decisionBudget(difficulty))

    if (!action) throw new Error('Opponent has no legal decision')

    commit(resolveBattleAction(state, PLAYER_INDEX.OPPONENT, action))
  })

  useEffect(() => {
    if (animating || state.phase !== BATTLE_PHASE.PLAYING || decisionOwner(state) !== PLAYER_INDEX.OPPONENT) return

    const timer = window.setTimeout(play, AI_SETTINGS.ACTION_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [state, animating])
}
