import { useEffect, useState } from 'react'
import type { BattleState } from '../../game/battle/types.ts'
import { battleMotion, BATTLE_MOTION_MS } from './battleMotion.ts'

export function useBattlePresentation(createInitial: () => BattleState) {
  const [state, setState] = useState(createInitial)
  const [transition, setTransition] = useState<{
    motion: NonNullable<ReturnType<typeof battleMotion>>
    next: BattleState
  } | null>(null)

  useEffect(() => {
    if (!transition) return

    const timer = window.setTimeout(() => {
      setState(transition.next)
      setTransition(null)
    }, BATTLE_MOTION_MS)

    return () => window.clearTimeout(timer)
  }, [transition])

  function present(next: BattleState) {
    const motion = battleMotion(next.history.slice(state.history.length))

    if (motion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTransition({ next, motion })
    } else {
      setState(next)
    }
  }

  function reset() {
    setTransition(null)
    setState(createInitial())
  }

  return { state, motion: transition?.motion, present, reset }
}
