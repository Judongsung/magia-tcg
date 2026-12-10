import { useCallback, useState } from 'react'
import { battleCards } from '../../../game/battle/cards/cardCatalog.ts'
import type { BattleCard, BattleState, PlayerIndex } from '../../../game/battle/types.ts'
import type { CardHoverTarget } from '../../shared/cards/hover/cardHoverTarget.ts'

export type BattleHoverTarget = (CardHoverTarget & { owner: PlayerIndex; concealedCost?: never; handInstanceId?: number }) | { anchor: HTMLElement; concealedCost: number }

export function useBattleHover(state: BattleState) {
  const cards = battleCards(state)
  const [hover, setHover] = useState<BattleHoverTarget | null>(null)
  const dismissHover = useCallback(() => setHover(null), [])

  function onHover(owner: PlayerIndex, entry?: BattleCard, anchor?: HTMLElement, activeTags?: string[], currentCost?: number) {
    if (!entry || !anchor) {
      setHover(null)

      return
    }

    const card = cards.get(entry.cardId)!
    const unit = state.players[owner].board.find(unit => unit?.instanceId === entry.instanceId)

    setHover({ card, anchor, activeTags, owner, stats: unit ?? undefined, currentCost,
      handInstanceId: currentCost !== undefined ? entry.instanceId : undefined })
  }

  function onHoverUnidentified(concealedCost: number, anchor: HTMLElement) {
    setHover({ concealedCost, anchor })
  }

  return { hover, dismissHover, onHover, onHoverUnidentified }
}
