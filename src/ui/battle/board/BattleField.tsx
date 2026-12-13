import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { EFFECT } from '../../../constants/cards/effects.ts'
import { RESOLUTION_STEP } from '../../../constants/battle/events.ts'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { useContext, type CSSProperties, type ReactNode } from 'react'
import type { BattleState, PlayerIndex } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { BATTLE_ACTION, BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { FieldRow } from './FieldRow.tsx'
import { multipleTargetPrompt } from '../input/effectChoices.ts'
import { FieldResources } from './FieldResources.tsx'
import type { BattleInput } from '../input/useBattleInput.ts'
import type { BattleMotion } from '../playback/useBattlePresentation.ts'
import type { BattleHoverHandler } from './cardHover.ts'

export function BattleField({ state, text, motion, input, resultTitle, onHover, onHoverUnidentified, children }: {
  state: BattleState
  text: GameText
  motion?: BattleMotion
  input: Pick<BattleInput, 'directOption' | 'slotActions' | 'pickSlot' | 'choiceAction' | 'selection' | 'isPlacement' | 'pendingSummon' | 'decision' | 'targets'>
  resultTitle?: string
  onHover: BattleHoverHandler
  onHoverUnidentified: (cost: number, anchor: HTMLElement) => void
  children: ReactNode
}) {
  const { directOption, slotActions, pickSlot, choiceAction, selection } = input
  const { hiddenHealthOwner } = useContext(BattleCardViewContext)!
  const [me, enemy] = state.players
  const labels = text.battle
  const enabled = (owner: PlayerIndex, slot: number) => {
    const option = directOption(state.players[owner].board[slot]?.instanceId)

    return option ? !option.unavailable : Boolean(slotActions(owner, slot).length)
  }
  const step = state.pendingChoice?.step
  const turnText = state.active === 0 ? labels.yourTurn : labels.theirTurn
  let instruction = resultTitle ?? turnText

  if (input.isPlacement && input.pendingSummon?.controller !== 1) instruction = labels.chooseSlot
  else if (selection?.kind === BATTLE_SELECTION.ATTACK) instruction = labels.attackTarget
  else if (step?.kind === RESOLUTION_STEP.EFFECT && step.effect.type === EFFECT.DISCARD_FROM_HAND) instruction = labels.discard
  else if (input.decision.multiple) instruction = multipleTargetPrompt(text, input.decision.multiple)
  else if (input.decision.options.some(option => option.direct)) instruction = labels.chooseTarget

  return <div className="arena-field" style={{ '--mana-slot-count': BATTLE_RULES.MANA_LIMIT } as CSSProperties}>
    <FieldRow owner={1} revealedUnits={motion?.revealed} board={enemy.board} text={text} hitUnits={motion?.units} attacker={motion?.attacker}
      hideHealth={hiddenHealthOwner === 1}
      enabled={i => enabled(1, i)} targets={input.targets}
      onSlot={i => pickSlot(1, i)} onHover={onHover.bind(null, 1)}
      onHoverUnidentified={onHoverUnidentified} />
    <FieldResources player={enemy} manaLabel={labels.enemyMana} text={text} onHover={onHover.bind(null, 1)} />
    <div className="arena-divider" role="status"><i />
      <span>{instruction}</span><i />
      {children}
    </div>
    <FieldRow owner={0} board={me.board} text={text} hitUnits={motion?.units} attacker={motion?.attacker} hideHealth={hiddenHealthOwner === 0}
      canDrag={i => !choiceAction && slotActions(0, i).some(action => action.type === BATTLE_ACTION.ATTACK)}
      enabled={i => enabled(0, i)} targets={input.targets}
      selected={selection?.kind === BATTLE_SELECTION.ATTACK ? selection.id : undefined} onSlot={i => pickSlot(0, i)} onHover={onHover.bind(null, 0)} />
    <FieldResources player={me} manaLabel={labels.myMana} text={text} onHover={onHover.bind(null, 0)} />
  </div>
}
