import { CHOICE_KIND } from '../../../constants/battle/input.ts'
import { designatedSlot, inFormation } from '../board/positions.ts'
import { CHOICE_SUFFIX } from '../../../constants/cards/effects.ts'
import { HEART, MECHANICS } from '../../../constants/battle/mechanics.ts'
import { drawCards } from '../turn/drawCards.ts'
import { effectDecision } from './decision.ts'
import type { EffectHandler } from './types.ts'

export const engineerHeartCodeCycle: EffectHandler = {
  apply(context) {
    const { state, owner, source } = context
    const player = state.players[owner]
    const slot = designatedSlot(state, owner, HEART.CODE)

    if (slot === undefined || player.board[slot]?.instanceId !== source.instanceId) return

    const formation = player.board.filter((unit, index) => unit && (index === slot || inFormation(state, owner, unit)))

    if (formation.length < MECHANICS.CODE_FORMATION) return
    if (!context.context?.cardsDrawn) drawCards(state, owner, MECHANICS.CODE_DRAW)
    if (state.result) return

    const picked = effectDecision(context, context.path + CHOICE_SUFFIX.DISCARD, player.hand.map(card => card.instanceId), CHOICE_KIND.TARGET, { ...context.context, cardsDrawn: true })

    if (picked === undefined) return

    const index = player.hand.findIndex(card => card.instanceId === picked)

    if (index >= 0) player.graveyard.push(...player.hand.splice(index, 1))
  },
}
