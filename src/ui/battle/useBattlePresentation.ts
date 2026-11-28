import { useEffect, useEffectEvent, useState } from 'react'
import { soundForEvent } from '../../audio/battleSounds.ts'
import { SoundEffects } from '../../audio/soundEffects.ts'
import type { SoundCue } from '../../audio/soundCues.ts'
import type { BattleState } from '../../game/battle/types.ts'
import { battleMotion, BATTLE_MOTION_MS } from './battleMotion.ts'

const OPPONENT_CARD_HOLD_MS = 1200
const CUE_SPACING_SECONDS = 0.065
const ATTACK_CONTACT_SECONDS = BATTLE_MOTION_MS * 0.42 / 1000

interface Transition {
  cards: string[]
  motion: ReturnType<typeof battleMotion>
  cues: SoundCue[]
  next: BattleState
}

export function useBattlePresentation(createInitial: () => BattleState, onPresented?: (next: BattleState) => void) {
  const [sounds] = useState(() => new SoundEffects())
  const [state, setState] = useState(createInitial)
  const [transition, setTransition] = useState<Transition | null>(null)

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

  function finish(next: BattleState) {
    setTransition(null)
    setState(next)
    onPresented?.(next)
  }

  function resolve(pending: Transition) {
    const spacing = Math.min(CUE_SPACING_SECONDS, BATTLE_MOTION_MS / 1000 / Math.max(1, pending.cues.length))
    let delay = 0

    for (const cue of pending.cues) {
      sounds.play(cue, delay)
      delay += cue.name === 'attack' ? ATTACK_CONTACT_SECONDS : spacing
    }

    if (pending.motion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTransition(pending)
    } else {
      finish(pending.next)
    }
  }

  const advance = useEffectEvent((pending: Transition) => {
    if (pending.cards.length > 0) {
      const remaining = { ...pending, cards: pending.cards.slice(1) }

      if (remaining.cards.length) setTransition(remaining)
      else resolve(remaining)
    } else {
      finish(pending.next)
    }
  })

  useEffect(() => {
    if (!transition) return

    const duration = transition.cards.length ? OPPONENT_CARD_HOLD_MS : BATTLE_MOTION_MS
    const timer = window.setTimeout(() => advance(transition), duration)

    return () => window.clearTimeout(timer)
  }, [transition])

  function present(next: BattleState) {
    const events = next.history.slice(state.history.length)
    const cards = events.flatMap(entry => entry.owner === 1 && entry.kind === 'play' ? [entry.cardId] : [])
    const cues = events.map(soundForEvent).filter(cue => cue !== undefined)
    const pending = { next, cards, cues, motion: battleMotion(events) }

    if (cards.length) setTransition(pending)
    else resolve(pending)
  }

  function reset() {
    sounds.close()
    sounds.activate()
    setTransition(null)
    setState(createInitial())
  }

  const opponentCard = transition?.cards[0]

  return { state, busy: transition !== null, opponentCard, motion: opponentCard ? undefined : transition?.motion, present, reset, selectCard: () => sounds.play({ name: 'card' }) }
}
