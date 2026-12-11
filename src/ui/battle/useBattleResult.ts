import { useRef, useState } from 'react'
import { saveCompletedBattle, type BattleHistoryContext } from '../../storage/battle/history.ts'
import type { BattleResult, BattleState } from '../../game/battle/types.ts'
import { battleResultText } from '../../locales/battleText.ts'
import type { GameText } from '../../locales/types.ts'

export interface BattleResultOptions {
  historyContext?: BattleHistoryContext
  onResult?: (result: BattleResult) => void
  onFinish?: (result: BattleResult) => void
  resultNotice?: string
}

export function useBattleResult(state: BattleState, text: GameText,
  { historyContext, onResult, onFinish, resultNotice }: BattleResultOptions,
  completeTraining?: (state: BattleState) => void,
) {
  const historySaved = useRef(false)
  const [historySaveFailed, setHistorySaveFailed] = useState(false)
  const result = state.result
  const resultTitle = result ? battleResultText(text, result.winner) : undefined
  const saveError = historySaveFailed ? text.battle.historySaveError : undefined
  const notice = [resultNotice, saveError].filter(Boolean).join(' ')
  let resultAction = text.battle.close
  let continueFromResult: (() => void) | undefined

  if (result && onFinish) {
    resultAction = result.winner === 0 ? text.adventure.claimReward : text.title.back
    continueFromResult = () => onFinish(result)
  } else if (result?.winner === 0 && completeTraining) {
    resultAction = text.freeBattle.done
    continueFromResult = () => completeTraining(state)
  }

  function recordResult(next: BattleState) {
    if (!next.result) return

    onResult?.(next.result)
    if (!historyContext || historySaved.current) return

    try {
      saveCompletedBattle(next, historyContext)
      historySaved.current = true
    } catch (error) {
      console.error('Could not save completed battle history', error)
      setHistorySaveFailed(true)
    }
  }

  function resetResult() {
    historySaved.current = false
    setHistorySaveFailed(false)
  }

  return { recordResult, resetResult, resultTitle, resultAction, continueFromResult, saveError, notice,
    showNavigation: !(result && onFinish) }
}
