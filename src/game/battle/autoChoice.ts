import { PLACEMENT_SCORE } from '../../constants/battleMechanics.ts'
import { COMBAT_TAGS } from '../../constants/battle.ts'
import { cardsById } from '../../data/cards/index.ts'
import { emptySlots } from './board.ts'
import { randomIndex } from './random.ts'
import type { BattleState, EffectSelections, PendingSummon, PlayerIndex } from './types.ts'

export function usesAutomaticChoices(state: BattleState, owner: PlayerIndex) {
  return owner === 1 && !state.deferOpponentChoices
}

export function automaticSelection(state: BattleState, plans: EffectSelections[]) {
  if (!plans.length || !Object.keys(plans[0]).length) return plans[0] ?? {}

  return plans[randomIndex(state, plans.length)]
}

export function automaticSlot(state: BattleState, pending: PendingSummon) {
  const player = state.players[pending.boardOwner]
  const opposing = state.players[pending.boardOwner === 0 ? 1 : 0]
  const taunt = cardsById.get(pending.cardId)!.tags.includes(COMBAT_TAGS.TAUNT)
  const slots = pending.replace ? player.board.flatMap((unit, index) => unit && unit.cardId !== pending.cardId ? [index] : []) : emptySlots(player)
  const scored = slots.map(slot => {
    const adjacent = Number(Boolean(player.board[slot - 1])) + Number(Boolean(player.board[slot + 1]))
    const distance = Math.abs(slot - (player.board.length - 1) / 2)
    const score = adjacent * (taunt ? PLACEMENT_SCORE.adjacentTaunt : PLACEMENT_SCORE.adjacent)
      + Number(Boolean(opposing.board[slot])) * (taunt ? PLACEMENT_SCORE.opposingTaunt : PLACEMENT_SCORE.opposing)
      - distance * PLACEMENT_SCORE.distanceFromCenter

    return { slot, score }
  })
  const best = Math.max(...scored.map(candidate => candidate.score))
  const candidates = scored.filter(candidate => candidate.score === best)

  return candidates[randomIndex(state, candidates.length)].slot
}
