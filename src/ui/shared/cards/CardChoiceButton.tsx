import type { PlayerIndex } from '../../../game/battle/types.ts'
import { DISCARD_AT_TURN_END_KEYWORD } from '../../../constants/keywordMarks.ts'
import { CARD_VARIANT } from '../../../constants/cards/definition.ts'
import { useCallback, useState, type ReactNode } from 'react'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardFrame, type CardVariant } from './CardFrame.tsx'
import { CardHoverPreview } from './hover/CardHoverPreview.tsx'

export function CardChoiceButton({ card, text, owner, currentCost, discardAtTurnEnd, stats, selected, unavailable, onPick, variant = CARD_VARIANT.COMPACT, children }: {
  card: CardDefinition; text: GameText; selected?: boolean; unavailable?: boolean; onPick: () => void
  discardAtTurnEnd?: boolean
  owner?: PlayerIndex; currentCost?: number; stats?: Pick<CardDefinition, 'attack' | 'health'>
  variant?: CardVariant; children?: ReactNode
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const dismiss = useCallback(() => setAnchor(null), [])
  const detailed = variant === CARD_VARIANT.DETAILED

  return <>
    <button type="button" className="card-choice" aria-label={text.cards[card.id].name} aria-pressed={selected} aria-disabled={unavailable}
      aria-description={discardAtTurnEnd ? text.keywords[DISCARD_AT_TURN_END_KEYWORD].name : undefined}
      onPointerEnter={event => { if (event.pointerType !== 'touch') setAnchor(event.currentTarget) }}
      onPointerLeave={dismiss} onClick={() => {
        if (unavailable) return
        if (!detailed) dismiss()
        onPick()
      }}>
      <CardFrame card={card} discardAtTurnEnd={discardAtTurnEnd} currentCost={currentCost} stats={stats} owner={detailed ? owner : 0} text={text} variant={variant} />
      {children}
    </button>
    {anchor && <CardHoverPreview card={card} discardAtTurnEnd={discardAtTurnEnd} anchor={anchor} text={text} onDismiss={dismiss} notesOnly={detailed} />}
  </>
}
