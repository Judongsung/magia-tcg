import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { BATTLE_SELECTION } from '../../../constants/battle/input.ts'
import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import type { BattleState } from '../../../game/battle/types.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import type { BattleInput } from '../input/useBattleInput.ts'
import { HandChoiceDialog } from './HandChoiceDialog.tsx'

export function DiscardPanel({ state, text, input, onCancel }: {
  state: BattleState; text: GameText; input: BattleInput; onCancel?: () => void
}) {
  const { selection, activeCard, decision, targets, directOption, pickEffect, confirmSelection } = input
  const sourceId = selection?.kind === BATTLE_SELECTION.HAND ? selection.id : undefined
  const hand = state.players[PLAYER_INDEX.PLAYER].hand.filter(card => card.instanceId !== sourceId)
  const labels = text.battle
  const { min, max } = decision.multiple ?? { min: 1, max: 1 }
  const prompt = min === 0 ? battleMessage(text, BATTLE_MESSAGE_KEY.DISCARD_UP_TO, { count: max })
    : max === 1 ? labels.discard : battleMessage(text, BATTLE_MESSAGE_KEY.DISCARD_RANGE, { min, max })
  const title = activeCard ? text.cards[activeCard]?.name ?? labels.discardTitle : labels.discardTitle

  return <HandChoiceDialog hand={hand} state={state} text={text} title={title} prompt={prompt}
    selected={targets} mark={labels.discardMark} onCancel={onCancel}
    unavailable={id => {
      const option = directOption(id)

      return !option || Boolean(option.unavailable)
    }}
    onPick={id => {
      const option = directOption(id)

      if (option) pickEffect(option)
    }}>
    <button type="button" className="menu-button" disabled={!decision.confirmed} onClick={confirmSelection}>
      {targets.size ? battleMessage(text, BATTLE_MESSAGE_KEY.DISCARD_COUNT, { count: targets.size })
        : min ? labels.discardMark : labels.discardNone}
    </button>
    {onCancel && <button type="button" onClick={onCancel}>{labels.cancel}</button>}
  </HandChoiceDialog>
}
