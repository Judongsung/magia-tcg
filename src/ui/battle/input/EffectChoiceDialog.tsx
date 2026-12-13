import { battlePowerText } from '../../../locales/battleAbility.ts'
import { battleMessage } from '../../../locales/battleText.ts'
import { BATTLE_MESSAGE_KEY } from '../../../constants/battle/messages.ts'
import { findHero } from '../../../game/heroes/registry.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { KeywordText } from '../../shared/KeywordText.tsx'
import { useId, useLayoutEffect, useContext, useRef, type ReactNode } from 'react'
import type { BattleState } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardChoiceButton } from '../../shared/cards/CardChoiceButton.tsx'
import { BATTLE_FIELD } from '../../../constants/battle/rules.ts'
import { multipleTargetPrompt, optionLabel, optionPrompt } from './effectChoices.ts'
import type { BattleInput } from './useBattleInput.ts'

export function EffectChoiceDialog({ state, input, text, onCancel, actions }: {
  state: BattleState
  input: Pick<BattleInput, 'activeCard' | 'menuOptions' | 'decision' | 'pickEffect'>
  text: GameText
  onCancel?: () => void
  actions?: ReactNode
}) {
  const { cards, viewCard } = useContext(BattleCardViewContext)!
  const { activeCard, menuOptions, decision, pickEffect } = input
  const modal = !decision.options.some(option => option.direct)
  const step = state.pendingChoice?.step
  const abilityOwner = step && BATTLE_FIELD.SOURCE in step ? step.owner : 0
  const selectedCard = activeCard ? cards.get(activeCard) : undefined
  const selectedHero = selectedCard ? undefined : findHero(activeCard ?? state.players[abilityOwner].heroId)
  const ability = selectedCard ? viewCard(selectedCard, abilityOwner).copy
    : selectedHero && battlePowerText(state, abilityOwner, selectedHero, text)
  const prompt = decision.multiple ? { text: multipleTargetPrompt(text, decision.multiple) } : optionPrompt(menuOptions[0], ability)
  const repeatProgress = step && 'context' in step ? step.context?.repeatProgress : undefined
  const progress = repeatProgress && battleMessage(text, BATTLE_MESSAGE_KEY.REPEAT_CHOICE_PROGRESS, repeatProgress)
  const title = ability?.name ?? text.battle.chooseMode
  const ref = useRef<HTMLDialogElement>(null)
  const promptId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current!

    if (modal) dialog.showModal()
    else dialog.show()

    return () => dialog.close()
  }, [modal])

  return <dialog ref={ref} className="arena-dialog arena-effect-choices" aria-label={title}
    aria-describedby={prompt || progress ? promptId : undefined}
    onCancel={event => { event.preventDefault(); onCancel?.() }}>
    <h2>{title}</h2>
    {(prompt || progress) && <p id={promptId} className="arena-effect-choices__prompt" aria-live="polite">
      {prompt && <KeywordText {...prompt} />}{prompt && progress && ' '}{progress}
    </p>}
    <div className="arena-effect-choices__options">
      {menuOptions.map(option => {
        const key = option.key + ':' + option.value

        if (option.cardId) {
          return <CardChoiceButton key={key} card={cards.get(option.cardId)!} text={text} onPick={() => pickEffect(option)}
            selected={option.selected} unavailable={option.unavailable} />
        }

        const label = optionLabel(option, text, ability)

        return <button className="arena-effect-option" key={key} type="button" onClick={() => pickEffect(option)}>
          <strong><KeywordText {...label} /></strong>
          {label.description && <span><KeywordText {...label.description} /></span>}
        </button>
      })}
    </div>
    {actions}
  </dialog>
}
