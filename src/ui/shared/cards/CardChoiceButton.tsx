import { CARD_VARIANT } from '../../../constants/cards/definition.ts'
import { useCallback, useState } from 'react'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardFrame } from './CardFrame.tsx'
import { CardHoverPreview } from './hover/CardHoverPreview.tsx'

export function CardChoiceButton({ card, text, selected, unavailable, onPick }: {
  card: CardDefinition; text: GameText; selected?: boolean; unavailable?: boolean; onPick: () => void
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const dismiss = useCallback(() => setAnchor(null), [])

  return <>
    <button type="button" aria-label={text.cards[card.id].name} aria-pressed={selected} aria-disabled={unavailable}
      onPointerEnter={event => { if (event.pointerType !== 'touch') setAnchor(event.currentTarget) }}
      onPointerLeave={dismiss} onClick={() => {
        if (unavailable) return
        dismiss()
        onPick()
      }}>
      <CardFrame card={card} owner={0} text={text} variant={CARD_VARIANT.COMPACT} />
    </button>
    {anchor && <CardHoverPreview card={card} anchor={anchor} text={text} onDismiss={dismiss} />}
  </>
}
