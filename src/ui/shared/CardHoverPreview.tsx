import { HoverPopup } from './HoverPopup.tsx'
import type { CardHoverTarget } from './cardHoverTarget.ts'
import type { GameText } from '../../locales/types.ts'
import { CardFrame } from './CardFrame.tsx'
import './card-hover-preview.css'

interface CardHoverPreviewProps extends CardHoverTarget {
  text: GameText
  onDismiss: () => void
}

export function CardHoverPreview({ card, text, anchor, onDismiss }: CardHoverPreviewProps) {
  return <HoverPopup anchor={anchor} className="card-hover-preview" onDismiss={onDismiss}>
    <CardFrame card={card} text={text} />
  </HoverPopup>
}
