import { TRIGGER } from '../../../constants/effects.ts'
import { designatedSlot } from '../auras.ts'
import { emptySlots, placeUnit } from '../board.ts'
import { queueTrigger } from '../events.ts'
import { effectDecision } from './decision.ts'
import type { EffectHandler } from './types.ts'

export const reviveEngineerHearts: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context
    const player = state.players[owner]
    const placed = (effect.placed as number[] | undefined) ?? []
    const slots = emptySlots(player)
    const candidates = player.graveyard.filter(card => slots.includes(designatedSlot(state, owner, card.cardId) ?? -1))

    if (placed.length < (effect.amount ?? 3) && candidates.length) {
      const key = context.path + '/member/' + placed.length
      const options: (number | string)[] = candidates.map(entry => entry.instanceId)

      if (placed.length) options.push('stop')

      const picked = effectDecision(context, key, options)

      if (picked === undefined) return
      if (picked !== 'stop') {
        const index = player.graveyard.findIndex(entry => entry.instanceId === picked)
        const [entry] = player.graveyard.splice(index, 1)
        const slot = designatedSlot(state, owner, entry.cardId)!

        placeUnit(state, owner, slot, { instanceId: entry.instanceId, cardId: entry.cardId })
        player.board[slot]!.attacked = true

        return { effects: [{ ...effect, placed: [...placed, slot] }], path: context.path }
      }
    }
    for (const slot of [...placed].sort((a, b) => a - b)) queueTrigger(state, owner, player.board[slot]!, TRIGGER.ENTER)
  },
}
