import { SOUND_CUE } from '../constants/sound.ts'

const IMPACT_TIER = {
  LIGHT: 'light',
  NORMAL: 'normal',
  HEAVY: 'heavy',
  CRUSHING: 'crushing',
  EXTREME: 'extreme',
} as const

type SoundName = (typeof SOUND_CUE)[keyof typeof SOUND_CUE]
type ImpactName = typeof SOUND_CUE.ATTACK | typeof SOUND_CUE.SHIELD

export type SoundCue =
  | { name: ImpactName; amount: number }
  | { name: typeof SOUND_CUE.DAMAGE; amount: number; hero?: boolean; lethal?: boolean }
  | { name: Exclude<SoundName, ImpactName | typeof SOUND_CUE.DAMAGE> }

export interface Tone {
  frequency: number
  endFrequency?: number
  duration: number
  volume: number
  type: OscillatorType
  delay?: number
}

export interface Noise {
  duration: number
  volume: number
  highpass: number
  delay?: number
}

interface Voice {
  tone: (tone: Tone) => void
  noise: (noise: Noise) => void
  chord: (frequencies: number[], options: Omit<Tone, 'frequency'>) => void
}

function impactTier(amount: number) {
  if (amount <= 2) return IMPACT_TIER.LIGHT
  if (amount <= 4) return IMPACT_TIER.NORMAL
  if (amount <= 6) return IMPACT_TIER.HEAVY
  if (amount <= 9) return IMPACT_TIER.CRUSHING

  return IMPACT_TIER.EXTREME
}

type CueByName = { [Cue in SoundCue as Cue['name']]: Cue }
type CuePlayers = { [Name in SoundName]: (voice: Voice, cue: CueByName[Name]) => void }

const CUE_PLAYERS: CuePlayers = {
  [SOUND_CUE.CARD]({ tone, noise }) {
    tone({ frequency: 420, endFrequency: 620, duration: 0.11, volume: 0.1, type: 'triangle' })
    noise({ duration: 0.07, volume: 0.035, highpass: 1600 })
  },
  [SOUND_CUE.SUMMON]({ chord }) {
    chord([180, 270, 360], { duration: 0.22, volume: 0.065, type: 'triangle' })
  },
  [SOUND_CUE.SPELL]({ tone }) {
    tone({ frequency: 620, endFrequency: 330, duration: 0.22, volume: 0.085, type: 'sine' })
    tone({ frequency: 780, endFrequency: 470, duration: 0.17, volume: 0.035, type: 'triangle', delay: 0.03 })
  },
  [SOUND_CUE.FORBIDDEN]({ tone, noise, chord }) {
    tone({ frequency: 118, endFrequency: 52, duration: 0.58, volume: 0.12, type: 'sine' })
    tone({ frequency: 236, endFrequency: 92, duration: 0.5, volume: 0.055, type: 'triangle', delay: 0.035 })
    chord([174, 207.65, 261.63], { duration: 0.42, volume: 0.036, type: 'sine', delay: 0.15 })
    noise({ duration: 0.34, volume: 0.025, highpass: 180 })
  },
  [SOUND_CUE.EQUIPMENT]({ tone }) {
    tone({ frequency: 760, endFrequency: 560, duration: 0.09, volume: 0.07, type: 'triangle' })
    tone({ frequency: 980, endFrequency: 720, duration: 0.08, volume: 0.03, type: 'triangle', delay: 0.025 })
  },
  [SOUND_CUE.ATTACK]({ tone, noise }, cue) {
    const tier = impactTier(cue.amount)
    const hit = {
      [IMPACT_TIER.LIGHT]: { air: 0.07, airVol: 0.065, highpass: 1500, start: 240, end: 145, toneVol: 0.075 },
      [IMPACT_TIER.NORMAL]: { air: 0.11, airVol: 0.10, highpass: 900, start: 180, end: 95, toneVol: 0.12 },
      [IMPACT_TIER.HEAVY]: { air: 0.14, airVol: 0.115, highpass: 650, start: 150, end: 72, toneVol: 0.13 },
      [IMPACT_TIER.CRUSHING]: { air: 0.17, airVol: 0.125, highpass: 420, start: 122, end: 52, toneVol: 0.14 },
      [IMPACT_TIER.EXTREME]: { air: 0.2, airVol: 0.13, highpass: 320, start: 105, end: 42, toneVol: 0.145 },
    }[tier]

    noise({ duration: hit.air, volume: hit.airVol, highpass: hit.highpass })
    tone({ frequency: hit.start, endFrequency: hit.end, duration: hit.air + 0.03, volume: hit.toneVol, type: 'sawtooth' })
    if (tier === IMPACT_TIER.HEAVY || tier === IMPACT_TIER.CRUSHING || tier === IMPACT_TIER.EXTREME) tone({ frequency: 96, endFrequency: 54, duration: 0.16, volume: 0.045, type: 'sine', delay: 0.015 })
    if (tier === IMPACT_TIER.CRUSHING || tier === IMPACT_TIER.EXTREME) noise({ duration: 0.11, volume: 0.035, highpass: 180, delay: 0.025 })
    if (tier === IMPACT_TIER.EXTREME) tone({ frequency: 58, endFrequency: 36, duration: 0.22, volume: 0.05, type: 'sine', delay: 0.025 })
  },
  [SOUND_CUE.DAMAGE]({ tone, noise }, cue) {
    const tier = impactTier(cue.amount)
    const hit = {
      [IMPACT_TIER.LIGHT]: { start: 230, end: 100, duration: 0.12, toneVol: 0.075, noiseVol: 0.04, highpass: 720 },
      [IMPACT_TIER.NORMAL]: { start: 190, end: 68, duration: 0.16, toneVol: 0.11, noiseVol: 0.065, highpass: 450 },
      [IMPACT_TIER.HEAVY]: { start: 150, end: 52, duration: 0.19, toneVol: 0.125, noiseVol: 0.075, highpass: 300 },
      [IMPACT_TIER.CRUSHING]: { start: 118, end: 42, duration: 0.22, toneVol: 0.135, noiseVol: 0.085, highpass: 220 },
      [IMPACT_TIER.EXTREME]: { start: 96, end: 34, duration: 0.26, toneVol: 0.14, noiseVol: 0.09, highpass: 170 },
    }[tier]

    tone({ frequency: hit.start, endFrequency: hit.end, duration: hit.duration, volume: hit.toneVol, type: 'sawtooth' })
    noise({ duration: Math.max(0.08, hit.duration * 0.65), volume: hit.noiseVol, highpass: hit.highpass })
    if (tier === IMPACT_TIER.HEAVY || tier === IMPACT_TIER.CRUSHING || tier === IMPACT_TIER.EXTREME) tone({ frequency: 92, endFrequency: 44, duration: 0.18, volume: 0.05, type: 'sine', delay: 0.015 })
    if (tier === IMPACT_TIER.CRUSHING || tier === IMPACT_TIER.EXTREME) noise({ duration: 0.16, volume: 0.04, highpass: 140, delay: 0.025 })
    if (cue.hero) tone({ frequency: 74, endFrequency: 48, duration: 0.13, volume: 0.038, type: 'sine', delay: 0.02 })
    if (cue.lethal && cue.hero) {
      tone({ frequency: 62, endFrequency: 31, duration: 0.28, volume: 0.065, type: 'sine', delay: 0.035 })
    }
  },
  [SOUND_CUE.SHIELD]({ tone, noise }, cue) {
    const tier = impactTier(cue.amount)
    const strong = tier === IMPACT_TIER.HEAVY || tier === IMPACT_TIER.CRUSHING || tier === IMPACT_TIER.EXTREME

    tone({ frequency: strong ? 1120 : 940, endFrequency: strong ? 350 : 420, duration: strong ? 0.24 : 0.18, volume: strong ? 0.095 : 0.08, type: 'triangle' })
    noise({ duration: strong ? 0.15 : 0.1, volume: strong ? 0.055 : 0.035, highpass: strong ? 1150 : 1500 })
    if (strong) tone({ frequency: 120, endFrequency: 58, duration: 0.17, volume: 0.04, type: 'sine', delay: 0.02 })
  },
  [SOUND_CUE.HEAL]({ chord }) {
    chord([440, 554, 659], { duration: 0.24, volume: 0.05, type: 'sine' })
  },
  [SOUND_CUE.POISON]({ tone }) {
    tone({ frequency: 155, endFrequency: 105, duration: 0.24, volume: 0.08, type: 'sine' })
    tone({ frequency: 232, endFrequency: 140, duration: 0.2, volume: 0.04, type: 'triangle', delay: 0.04 })
  },
  [SOUND_CUE.DEATH]({ tone, noise }) {
    noise({ duration: 0.28, volume: 0.09, highpass: 300 })
    tone({ frequency: 170, endFrequency: 45, duration: 0.3, volume: 0.1, type: 'sawtooth' })
  },
  [SOUND_CUE.EXILE]({ tone }) {
    tone({ frequency: 360, endFrequency: 70, duration: 0.42, volume: 0.09, type: 'sine' })
    tone({ frequency: 540, endFrequency: 90, duration: 0.36, volume: 0.045, type: 'triangle', delay: 0.03 })
  },
  [SOUND_CUE.DRAW]({ tone }) {
    tone({ frequency: 520, endFrequency: 690, duration: 0.09, volume: 0.065, type: 'triangle' })
  },
  [SOUND_CUE.CONNECT]({ tone }) {
    tone({ frequency: 340, endFrequency: 540, duration: 0.18, volume: 0.055, type: 'sine' })
    tone({ frequency: 510, endFrequency: 720, duration: 0.17, volume: 0.035, type: 'sine', delay: 0.035 })
  },
  [SOUND_CUE.TURN]({ chord }) {
    chord([330, 415, 494], { duration: 0.2, volume: 0.04, type: 'triangle' })
  },
  [SOUND_CUE.VERSUS]({ tone, chord }) {
    tone({ frequency: 110, endFrequency: 220, duration: 0.34, volume: 0.09, type: 'sawtooth' })
    chord([220, 329.63, 440], { duration: 0.34, volume: 0.045, type: 'triangle', delay: 0.16 })
  },
  [SOUND_CUE.VICTORY]({ tone }) {
    [392, 494, 587, 784].forEach((frequency, i) => tone({ frequency, duration: 0.28, volume: 0.06, type: 'triangle', delay: i * 0.11 }))
  },
  [SOUND_CUE.DEFEAT]({ tone }) {
    [330, 247, 196, 147].forEach((frequency, i) => tone({ frequency, duration: 0.3, volume: 0.055, type: 'sine', delay: i * 0.12 }))
  },
}

export function renderCue<Name extends SoundName>(voice: Voice, cue: CueByName[Name] & { name: Name }) {
  CUE_PLAYERS[cue.name](voice, cue)
}
