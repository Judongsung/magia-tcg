import { SOUND_CUE } from '../constants/sound.ts'
import { renderCue, type Noise, type SoundCue, type Tone } from './soundCues.ts'

const SFX_VOLUME = 0.72
const MASTER_VOLUME = 0.9
const CUE_GAIN: Partial<Record<SoundCue['name'], number>> = {
  [SOUND_CUE.ATTACK]: 0.72, [SOUND_CUE.DAMAGE]: 0.68, [SOUND_CUE.EQUIPMENT]: 0.62, [SOUND_CUE.SHIELD]: 0.62, [SOUND_CUE.DEATH]: 0.72, [SOUND_CUE.SPELL]: 0.78,
}

export class SoundEffects {
  private context?: AudioContext
  private output?: GainNode

  activate() {
    if (!window.AudioContext) return

    if (!this.context) {
      let context: AudioContext

      try {
        context = new AudioContext()
      } catch (error) {
        console.warn('Could not open battle audio output', error)

        return
      }

      const bus = context.createGain()
      const limiter = context.createDynamicsCompressor()
      const master = context.createGain()

      bus.gain.value = SFX_VOLUME
      master.gain.value = MASTER_VOLUME
      limiter.threshold.value = -18
      limiter.knee.value = 18
      limiter.ratio.value = 5
      limiter.attack.value = 0.004
      limiter.release.value = 0.14
      bus.connect(limiter).connect(master).connect(context.destination)
      this.context = context
      this.output = bus
      this.play({ name: SOUND_CUE.VERSUS })
    }

    if (this.context.state === 'suspended') {
      void this.context.resume().catch(error => console.warn('Could not resume battle audio', error))
    }
  }

  close() {
    const context = this.context

    this.context = undefined
    this.output = undefined
    if (context) void context.close().catch(error => console.warn('Could not close battle audio', error))
  }

  play(cue: SoundCue, delaySeconds = 0) {
    const context = this.context
    const output = this.output

    if (!context || !output) return

    const base = context.currentTime + delaySeconds
    const volumeScale = CUE_GAIN[cue.name] ?? 0.82

    const tone = ({ frequency, endFrequency, duration, volume, type, delay = 0 }: Tone) => {
      const start = base + delay
      const end = start + duration
      const oscillator = context.createOscillator()
      const gain = context.createGain()

      oscillator.type = type
      oscillator.frequency.setValueAtTime(frequency, start)
      if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, end)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(volume * volumeScale, start + Math.min(0.008, duration / 2))
      gain.gain.exponentialRampToValueAtTime(0.0001, end)
      oscillator.connect(gain).connect(output)
      oscillator.start(start)
      oscillator.stop(end + 0.02)
    }

    const noise = ({ duration, volume, highpass, delay = 0 }: Noise) => {
      const start = base + delay
      const buffer = context.createBuffer(1, Math.max(1, Math.floor(context.sampleRate * duration)), context.sampleRate)
      const samples = buffer.getChannelData(0)
      const source = context.createBufferSource()
      const filter = context.createBiquadFilter()
      const gain = context.createGain()

      for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length)
      source.buffer = buffer
      filter.type = 'highpass'
      filter.frequency.value = highpass
      gain.gain.setValueAtTime(volume * volumeScale, start)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
      source.connect(filter).connect(gain).connect(output)
      source.start(start)
    }

    renderCue({
      tone, noise,
      chord(frequencies, options) {
        frequencies.forEach((frequency, index) => tone({ ...options, frequency, delay: (options.delay ?? 0) + index * 0.015 }))
      },
    }, cue)
  }
}
