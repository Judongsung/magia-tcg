import { SOUND_CUE } from '../../../constants/sound.ts'
import { BATTLE_EVENT, LOG_SUBJECT } from '../../../constants/battle/events.ts'
import { useEffect, useEffectEvent, useState } from 'react'
import { soundForEvent } from '../../../audio/battleSounds.ts'
import { SoundEffects } from '../../../audio/soundEffects.ts'
import type { SoundCue } from '../../../audio/soundCues.ts'
import type { BattleState } from '../../../game/battle/types.ts'
import { battleCards } from '../../../game/battle/cards/cardCatalog.ts'
import type { BattleResolution } from './battleResolution.ts'
import { BATTLE_MOTION_MS } from '../../../constants/battle/input.ts'
import { BATTLE_DISCARD_MOTION_MS, BATTLE_DRAW_MOTION_MS, OPPONENT_PLAY_HOLD_MS } from '../../../constants/battle/presentation.ts'
import { loadOpponentPlaySpeed } from '../../../storage/battle/presentationSettings.ts'
import { battleMotion, discardedInstanceIds } from './battleMotion.ts'

const BATTLE_MOTION_PAUSE_MS = 160
const CUE_SPACING_SECONDS = 0.065
const ATTACK_CONTACT_SECONDS = BATTLE_MOTION_MS * 0.42 / 1000

interface PresentationFrame {
  plays: { type: typeof LOG_SUBJECT.CARD | typeof LOG_SUBJECT.POWER; id: string; concealedCost?: number }[]
  motion: ReturnType<typeof battleMotion>
  discards: number[]
  cues: SoundCue[]
  next: BattleState
  drawnInstanceId?: number
}

export type BattleMotion = PresentationFrame['motion']
export type OpponentPlay = PresentationFrame['plays'][number]

interface Transition {
  frames: PresentationFrame[]
  index: number
  plays: PresentationFrame['plays']
  pause?: boolean
  discarding?: boolean
}

export function useBattlePresentation(createInitial: () => BattleState, onPresented?: (next: BattleState) => void) {
  const [sounds] = useState(() => new SoundEffects())
  const [opponentPlaySpeed] = useState(loadOpponentPlaySpeed)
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

  function finishFrame(pending: Transition) {
    const frame = pending.frames[pending.index]
    const index = pending.index + 1

    if (index === pending.frames.length) {
      finish(frame.next)

      return
    }

    setState(frame.next)
    const nextFrame = pending.frames[index]

    if (frame.drawnInstanceId !== undefined || (!frame.motion && nextFrame.drawnInstanceId !== undefined)) {
      showFrame(pending.frames, index)
    } else {
      setTransition({ frames: pending.frames, index, plays: [], pause: true })
    }
  }

  function resolve(pending: Transition) {
    const frame = pending.frames[pending.index]
    const spacing = Math.min(CUE_SPACING_SECONDS, BATTLE_MOTION_MS / 1000 / Math.max(1, frame.cues.length))
    let delay = 0

    for (const cue of frame.cues) {
      sounds.play(cue, delay)
      delay += cue.name === SOUND_CUE.ATTACK ? ATTACK_CONTACT_SECONDS : spacing
    }

    if (frame.drawnInstanceId !== undefined) setState(frame.next)
    if (frame.motion || frame.drawnInstanceId !== undefined) setTransition(pending)
    else finishFrame(pending)
  }

  function showDiscardsOrResolve(pending: Transition) {
    if (pending.frames[pending.index].discards.length) setTransition({ ...pending, discarding: true })
    else resolve(pending)
  }

  function showFrame(frames: PresentationFrame[], index: number) {
    const pending = { frames, index, plays: frames[index].plays }

    if (pending.plays.length) setTransition(pending)
    else showDiscardsOrResolve(pending)
  }

  const advance = useEffectEvent((pending: Transition) => {
    if (pending.pause) {
      showFrame(pending.frames, pending.index)
    } else if (pending.plays.length) {
      const remaining = { ...pending, plays: pending.plays.slice(1) }

      if (remaining.plays.length) setTransition(remaining)
      else showDiscardsOrResolve(remaining)
    } else if (pending.discarding) {
      resolve({ ...pending, discarding: false })
    } else {
      finishFrame(pending)
    }
  })

  useEffect(() => {
    if (!transition) return

    const frame = transition.frames[transition.index]
    const motionDuration = frame.drawnInstanceId === undefined ? BATTLE_MOTION_MS : BATTLE_DRAW_MOTION_MS
    const duration = transition.pause ? BATTLE_MOTION_PAUSE_MS
      : transition.plays.length ? OPPONENT_PLAY_HOLD_MS[opponentPlaySpeed]
      : transition.discarding ? frame.discards.length * BATTLE_DISCARD_MOTION_MS : motionDuration
    const timer = window.setTimeout(() => advance(transition), duration)

    return () => window.clearTimeout(timer)
  }, [transition, opponentPlaySpeed])

  function present({ next, checkpoints }: BattleResolution) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const snapshots: BattleResolution['checkpoints'] = reducedMotion ? [{ state: next }] : [...checkpoints, { state: next }]
    const frames = snapshots.map(({ state: snapshot, drawnInstanceId }, index): PresentationFrame => {
      const previous = snapshots[index - 1]?.state ?? state
      const events = snapshot.history.slice(previous.history.length)
      const plays: PresentationFrame['plays'] = []
      const cards = battleCards(snapshot)
      const cues = events.map(event => soundForEvent(event, cards)).filter(cue => cue !== undefined)

      for (const entry of events) {
        if (entry.owner !== 1) continue
        if (entry.kind === BATTLE_EVENT.PLAY) plays.push({ type: LOG_SUBJECT.CARD, id: entry.cardId, concealedCost: entry.concealedCost })
        if (entry.kind === BATTLE_EVENT.POWER) plays.push({ type: LOG_SUBJECT.POWER, id: entry.heroId })
      }

      const discards = reducedMotion ? [] : discardedInstanceIds(events)

      return { next: snapshot, plays, cues, drawnInstanceId, discards, motion: reducedMotion ? null : battleMotion(events) }
    })

    showFrame(frames, 0)
  }

  function reset() {
    sounds.close()
    sounds.activate()
    setTransition(null)
    setState(createInitial())
  }

  const opponentPlay = transition?.plays[0]
  const frame = transition?.pause || opponentPlay ? undefined : transition?.frames[transition.index]
  const visibleFrame = transition?.discarding ? undefined : frame

  return {
    state,
    busy: transition !== null,
    opponentPlay,
    // Keep discarded cards hidden until the next hand state replaces the old one.
    discards: frame?.discards,
    motion: visibleFrame?.motion,
    drawnInstanceId: visibleFrame?.drawnInstanceId,
    present,
    reset,
    selectCard: () => sounds.play({ name: SOUND_CUE.CARD }),
  }
}
