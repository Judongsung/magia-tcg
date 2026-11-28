import { CHOICE_SUFFIX } from '../../../constants/effects.ts'
import { HEART, MECHANICS } from '../../../constants/battleMechanics.ts'
import { inFormation } from '../auras.ts'
import { drawCards } from '../setup.ts'
import { effectDecision } from './decision.ts'
import type { EffectHandler } from './types.ts'

export const engineerHeartCodeCycle: EffectHandler = {
  apply(context) {
    const { state, owner, source, effect } = context
    const player = state.players[owner]
    const formation = player.board.filter(unit => unit && inFormation(state, owner, unit))

    if (formation.length < MECHANICS.CODE_FORMATION || !formation.some(unit => unit?.instanceId === source.instanceId && unit.cardId === HEART.CODE)) return
    if (!effect.drawn) drawCards(state, owner, MECHANICS.CODE_DRAW)
    if (state.result) return

    const picked = effectDecision(context, context.path + CHOICE_SUFFIX.DISCARD, player.hand.map(card => card.instanceId), { ...effect, drawn: true })

    if (picked === undefined) return

    const index = player.hand.findIndex(card => card.instanceId === picked)

    if (index >= 0) player.graveyard.push(...player.hand.splice(index, 1))
  },
}
