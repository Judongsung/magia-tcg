import { useContext, useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { CARD_VARIANT } from '../../../constants/cards/definition.ts'
import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { effectiveCardCost } from '../../../game/battle/cards/cardCost.ts'
import type { BattleCard, BattleState } from '../../../game/battle/types.ts'
import { expectedUnitStats } from '../../../locales/battleAbility.ts'
import type { GameText } from '../../../locales/types.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { CardChoiceButton } from '../../shared/cards/CardChoiceButton.tsx'

const SINGLE_ROW_LIMIT = 5

interface HandChoiceProps {
  hand: BattleCard[]
  state?: BattleState
  text: GameText
  title: string
  prompt: string
  mark: string
  selected: ReadonlySet<number>
  unavailable?: (id: number) => boolean
  onPick: (id: number) => void
  onCancel?: () => void
  headerAction?: ReactNode
  children: ReactNode
}

export function HandChoiceDialog({ hand, state, text, title, prompt, mark, selected, unavailable,
  onPick, onCancel, headerAction, children }: HandChoiceProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const promptId = useId()
  const { cards } = useContext(BattleCardViewContext)!
  const owner = PLAYER_INDEX.PLAYER

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="arena-dialog arena-hand-choice" aria-label={title}
    aria-describedby={promptId} onCancel={event => { event.preventDefault(); onCancel?.() }}>
    <header><h2>{title}</h2>{headerAction}</header>
    <div className="arena-hand-choice__body">
      <p id={promptId}>{prompt}</p>
      <div className="arena-hand-choice__cards" data-many={hand.length > SINGLE_ROW_LIMIT}>
        {hand.map(entry => {
          const picked = selected.has(entry.instanceId)
          const card = cards.get(entry.cardId)!

          return <CardChoiceButton key={entry.instanceId} card={card} text={text} variant={CARD_VARIANT.DETAILED}
            discardAtTurnEnd={entry.discardAtTurnEnd} owner={state && owner} currentCost={state && effectiveCardCost(entry, card, state, owner)}
            stats={state && expectedUnitStats(state, owner, card, entry)}
            selected={picked} unavailable={unavailable?.(entry.instanceId)} onPick={() => onPick(entry.instanceId)}>
            {picked && <span className="arena-hand-choice__mark">{mark}</span>}
          </CardChoiceButton>
        })}
      </div>
      <div className="arena-hand-choice__actions">{children}</div>
    </div>
  </dialog>
}
