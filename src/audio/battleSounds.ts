import { cardsById } from '../data/cards/index.ts'
import type { BattleLogEntry } from '../game/battle/types.ts'
import type { SoundCue } from './soundCues.ts'

export function soundForEvent(event: BattleLogEntry): SoundCue | undefined {
  switch (event.kind) {
    case 'attack': return { name: 'attack', amount: event.attackPower }
    case 'shield': return { name: 'shield', amount: event.amount }
    case 'unitDamage':
    case 'heroDamage':
      if (event.poison) return { name: 'poison' }

      return { name: 'damage', amount: event.amount, hero: event.kind === 'heroDamage', lethal: event.kind === 'heroDamage' && event.lethal }
    case 'fatigue': return { name: 'damage', amount: event.amount, hero: true }
    case 'play': {
      const card = cardsById.get(event.cardId)!

      if (card.type === 'unit') return
      if (card.tags.includes('forbidden-magic')) return { name: 'forbidden' }

      return { name: card.type === 'equipment' ? 'equipment' : 'spell' }
    }
    case 'repair':
    case 'heroHeal': return { name: 'heal' }
    case 'projectProgress':
    case 'disconnect':
    case 'linkSpread': return { name: 'connect' }
    case 'projectComplete': return { name: 'victory' }
    case 'result': return { name: event.winner === null ? 'turn' : event.winner === 0 ? 'victory' : 'defeat' }
    case 'burn': return { name: 'draw' }
    case 'turn':
    case 'draw':
    case 'summon':
    case 'poison':
    case 'connect':
    case 'exile':
    case 'death': return { name: event.kind }
    case 'sample':
    case 'power': return undefined
  }
}
