import { expectedUnitStats } from '../../../locales/battleAbility.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { BATTLE_DISCARD_MOTION_MS } from '../../../constants/battle/presentation.ts'
import { DISCARD_AT_TURN_END_KEYWORD } from '../../../constants/keywordMarks.ts'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { useContext, type CSSProperties } from 'react'
import { effectiveCardCost } from '../../../game/battle/cards/cardCost.ts'
import { hasReadyConditionalPlayEffect } from '../../../game/battle/resolution/effectPlan.ts'
import type { BattleState, PlayerIndex } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { BATTLE_FIELD } from '../../../constants/battle/rules.ts'
import { CardFace } from './CardFace.tsx'
import type { BattleInput } from '../input/useBattleInput.ts'
import type { BattleHoverHandler } from './cardHover.ts'

export function BattleHand({ state, owner, text, input, drawnInstanceId, discards, onHover, dismissHover }: {
  state: BattleState
  owner: PlayerIndex
  text: GameText
  input: Pick<BattleInput, 'actions' | 'directOption' | 'selection' | 'selectHand' | 'pickEffect'>
  drawnInstanceId?: number
  discards?: readonly number[]
  onHover: BattleHoverHandler
  dismissHover: () => void
}) {
  const { actions, directOption, selection, selectHand, pickEffect } = input
  const { cards, hiddenHealthOwner } = useContext(BattleCardViewContext)!
  const player = state.players[owner]
  const labels = text.battle
  const hidden = owner === 1 && !state.players[0].opponentHandRevealed

  return <section className={'arena-hand ' + (owner === 0 ? 'arena-hand--mine' : 'arena-hand--enemy')}
    aria-label={owner === 0 ? labels.myHand : labels.enemyHand}>
    <h2>{owner === 0 ? labels.myHand : labels.enemyHand} <b>{player.hand.length}</b></h2>
    <div className="arena-hand__cards" data-hidden={hidden}
      style={{ '--hand-intervals': Math.max(1, player.hand.length - 1) } as CSSProperties}>{player.hand.map(entry => {
      const index = discards?.indexOf(entry.instanceId) ?? -1
      const motion = {
        'data-drawn': entry.instanceId === drawnInstanceId || undefined,
        'data-discarded': index >= 0 ? labels.discarded : undefined,
        style: index >= 0 ? { animationDuration: BATTLE_DISCARD_MOTION_MS + 'ms', animationDelay: index * BATTLE_DISCARD_MOTION_MS + 'ms' } : undefined,
      }

      if (hidden) return <span key={entry.instanceId} className="arena-cardback" aria-hidden="true" {...motion}><i /></span>

      const card = cards.get(entry.cardId)!
      const cost = effectiveCardCost(entry, card, state, owner)
      const playable = owner === 0 && actions.some(action => BATTLE_FIELD.INSTANCE_ID in action && action.instanceId === entry.instanceId)
      const effect = directOption(entry.instanceId)
      const conditionReady = Boolean(playable && !effect && hasReadyConditionalPlayEffect(state, owner, card, entry.instanceId))

      const description = [
        entry.discardAtTurnEnd && text.keywords[DISCARD_AT_TURN_END_KEYWORD].name,
        conditionReady && labels.conditionalEffectReady,
      ].filter(Boolean).join(' · ')

      return <button key={entry.instanceId} type="button" aria-label={text.cards[entry.cardId].name}
        aria-description={description || undefined}
        data-hand={entry.instanceId} data-instance={entry.instanceId} data-target={Boolean(effect)} {...motion}
        data-drag-source={playable && !effect ? BATTLE_SELECTION.HAND : undefined}
        data-condition-ready={conditionReady || undefined}
        aria-disabled={effect ? Boolean(effect.unavailable) : !playable} aria-pressed={effect?.selected}
        data-selected={effect?.selected || (selection?.kind === BATTLE_SELECTION.HAND && selection.id === entry.instanceId)}
        onPointerEnter={event => { if (event.pointerType !== 'touch') onHover(owner, entry, event.currentTarget, undefined, cost) }}
        onPointerLeave={dismissHover} onClick={() => { if (effect) pickEffect(effect); else if (playable) selectHand(entry.instanceId) }}>
        <CardFace entry={entry} text={text} expected={expectedUnitStats(state, owner, card, entry)} cost={cost}
          hideHealth={hiddenHealthOwner === owner} />
      </button>
    })}</div>
  </section>
}
