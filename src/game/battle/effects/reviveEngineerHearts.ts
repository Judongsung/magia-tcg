import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import { designatedSlot } from '../board/positions.ts'
import { MECHANICS } from '../../../constants/battle/mechanics.ts'
import { TRIGGER, STOP_SELECTION, CHOICE_SUFFIX } from '../../../constants/cards/effects.ts'
import { emptySlots, placeUnit } from '../board/board.ts'
import { queueTrigger } from '../resolution/events.ts'
import { effectDecision } from './decision.ts'
import type { EffectHandler } from './types.ts'

export const reviveEngineerHearts: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context
    const player = state.players[owner]
    const placed = context.context?.placedSlots ?? []
    const slots = emptySlots(state, player)
    const candidates = player.graveyard.filter(card => slots.includes(designatedSlot(state, owner, card.cardId) ?? -1))

    if (placed.length < (effect.amount ?? MECHANICS.DEFAULT_REVIVE_COUNT) && candidates.length) {
      const key = context.path + CHOICE_SUFFIX.MEMBER + placed.length
      const options: (number | string)[] = candidates.map(entry => entry.instanceId)

      if (placed.length) options.push(STOP_SELECTION)

      const picked = effectDecision(context, key, options, CHOICE_KIND.CARD)

      if (picked === undefined) return
      if (picked !== STOP_SELECTION) {
        const index = player.graveyard.findIndex(entry => entry.instanceId === picked)
        const [entry] = player.graveyard.splice(index, 1)
        const slot = designatedSlot(state, owner, entry.cardId)!

        placeUnit(state, owner, slot, { instanceId: entry.instanceId, cardId: entry.cardId })
        player.board[slot]!.attacked = true

        return { effects: [effect], path: context.path, context: { ...context.context, placedSlots: [...placed, slot] } }
      }
    }
    for (const slot of [...placed].sort((a, b) => a - b)) queueTrigger(state, owner, player.board[slot]!, TRIGGER.ENTER)
  },
}
