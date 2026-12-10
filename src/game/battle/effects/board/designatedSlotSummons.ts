import { designatedSlot } from '../../board/positions.ts'
import { emptySlots, placeUnit } from '../../board/board.ts'
import { battleCards } from '../../cards/cardCatalog.ts'
import { matchesCard } from '../../resolution/conditions.ts'
import { randomIndex } from '../../random.ts'
import { queueTrigger } from '../../resolution/events.ts'
import { CHOICE_KIND } from '../../../../constants/battle/input.ts'
import { MECHANICS } from '../../../../constants/battle/mechanics.ts'
import { CHOICE_SUFFIX, TRIGGER, STOP_SELECTION } from '../../../../constants/cards/effects.ts'
import { effectDecision } from '../decision.ts'
import { recordSummon } from './summon.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../../types.ts'
import type { CardFilter } from '../../../cards/definition.ts'
import type { EffectHandler } from '../types.ts'

function candidatesForSlots(state: BattleState, owner: PlayerIndex, pile: BattleCard[], filter?: CardFilter) {
  const slots = emptySlots(state, state.players[owner])
  const catalog = battleCards(state)

  return pile.filter(entry => {
    const slot = designatedSlot(state, owner, entry.cardId)

    return slot !== undefined && slots.includes(slot) && matchesCard(catalog.get(entry.cardId)!, filter)
  })
}

function queueEnterEffects(state: BattleState, owner: PlayerIndex, placed: readonly number[]) {
  const board = state.players[owner].board

  for (const slot of [...placed].sort((a, b) => a - b)) queueTrigger(state, owner, board[slot]!, TRIGGER.ENTER)
}

export const summonToDesignatedSlots: EffectHandler = {
  refreshAuras: true,
  apply({ state, owner, effect, result }) {
    const player = state.players[owner]
    const placed: number[] = []

    for (let i = 0; i < (effect.amount ?? 1); i++) {
      const candidates = candidatesForSlots(state, owner, player.deck, effect.filter)

      if (!candidates.length) break

      const entry = candidates[randomIndex(state, candidates.length)]
      const target = designatedSlot(state, owner, entry.cardId)!

      player.deck.splice(player.deck.indexOf(entry), 1)
      placeUnit(state, owner, target, { cardId: entry.cardId, instanceId: entry.instanceId })
      recordSummon(result, owner, entry)
      placed.push(target)
    }
    queueEnterEffects(state, owner, placed)
  },
}

export const reviveToDesignatedSlots: EffectHandler = {
  refreshAuras: true,
  apply(context) {
    const { state, owner, effect } = context
    const player = state.players[owner]
    const placed = context.context?.placedSlots ?? []
    const candidates = candidatesForSlots(state, owner, player.graveyard, effect.filter)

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
        recordSummon(context.result, owner, entry)
        player.board[slot]!.attacked = true

        return { resume: true, effects: [effect], path: context.path, context: { ...context.context, placedSlots: [...placed, slot] } }
      }
    }
    queueEnterEffects(state, owner, placed)
  },
}
