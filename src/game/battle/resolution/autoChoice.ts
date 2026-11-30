import { opponent } from '../players.ts'
import { PLACEMENT_SCORE } from '../../../constants/battle/mechanics.ts'
import { COMBAT_TAGS } from '../../../constants/battle/rules.ts'
import { cardsById } from '../../../data/cards/index.ts'
import { emptySlots } from '../board/board.ts'
import { randomIndex } from '../random.ts'
import type { BattleState, EffectSelections, PendingSummon, PlayerIndex } from '../types.ts'

export function usesAutomaticChoices(state: BattleState, owner: PlayerIndex) {
  return owner === 1 && !state.deferOpponentChoices
}

export function automaticSelection(state: BattleState, plans: EffectSelections[]) {
  if (!plans.length || !Object.keys(plans[0]).length) return plans[0] ?? {}

  return plans[randomIndex(state, plans.length)]
}

export function automaticSlot(state: BattleState, pending: PendingSummon) {
  const player = state.players[pending.boardOwner]
  const opposing = state.players[opponent(pending.boardOwner)]
  const taunt = cardsById.get(pending.cardId)!.tags.includes(COMBAT_TAGS.TAUNT)
  const slots = pending.replace ? player.board.flatMap((unit, index) => unit && unit.cardId !== pending.cardId ? [index] : []) : emptySlots(player)
  const scored = slots.map(slot => {
    const adjacent = Number(Boolean(player.board[slot - 1])) + Number(Boolean(player.board[slot + 1]))
    const distance = Math.abs(slot - (player.board.length - 1) / 2)
    const score = adjacent * (taunt ? PLACEMENT_SCORE.ADJACENT_TAUNT : PLACEMENT_SCORE.ADJACENT)
      + Number(Boolean(opposing.board[slot])) * (taunt ? PLACEMENT_SCORE.OPPOSING_TAUNT : PLACEMENT_SCORE.OPPOSING)
      - distance * PLACEMENT_SCORE.DISTANCE_FROM_CENTER

    return { slot, score }
  })
  const best = Math.max(...scored.map(candidate => candidate.score))
  const candidates = scored.filter(candidate => candidate.score === best)

  return candidates[randomIndex(state, candidates.length)].slot
}
