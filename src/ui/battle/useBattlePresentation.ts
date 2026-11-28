import { useEffect, useState } from 'react'
import { soundForEvent } from '../../audio/battleSounds.ts'
import { SoundEffects } from '../../audio/soundEffects.ts'
import type { BattleState } from '../../game/battle/types.ts'
import { battleMotion, BATTLE_MOTION_MS } from './battleMotion.ts'

const CUE_SPACING_SECONDS = 0.065
const ATTACK_CONTACT_SECONDS = BATTLE_MOTION_MS * 0.42 / 1000

export function useBattlePresentation(createInitial: () => BattleState) {
  const [sounds] = useState(() => new SoundEffects())
  const [state, setState] = useState(createInitial)
  const [transition, setTransition] = useState<{
    motion: NonNullable<ReturnType<typeof battleMotion>>
    next: BattleState
  } | null>(null)

  useEffect(() => {
    const activate = () => sounds.activate()

    if (navigator.userActivation?.hasBeenActive) activate()
    window.addEventListener('pointerdown', activate, true)
    window.addEventListener('click', activate, true)

    return () => {
      window.removeEventListener('pointerdown', activate, true)
      window.removeEventListener('click', activate, true)
      sounds.close()
    }
  }, [sounds])

  useEffect(() => {
    if (!transition) return

    const timer = window.setTimeout(() => {
      setState(transition.next)
      setTransition(null)
    }, BATTLE_MOTION_MS)

    return () => window.clearTimeout(timer)
  }, [transition])

  function present(next: BattleState) {
    const events = next.history.slice(state.history.length)
    const motion = battleMotion(events)
    const cues = events.map(soundForEvent).filter(cue => cue !== undefined)
    const spacing = Math.min(CUE_SPACING_SECONDS, BATTLE_MOTION_MS / 1000 / Math.max(1, cues.length))
    let delay = 0

    for (const cue of cues) {
      sounds.play(cue, delay)
      delay += cue.name === 'attack' ? ATTACK_CONTACT_SECONDS : spacing
    }

    if (motion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTransition({ next, motion })
    } else {
      setState(next)
    }
  }

  function reset() {
    sounds.close()
    sounds.activate()
    setTransition(null)
    setState(createInitial())
  }

  return { state, motion: transition?.motion, present, reset, selectCard: () => sounds.play({ name: 'card' }) }
}
