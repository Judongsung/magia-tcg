import { useState } from 'react'
import { DISCARD_AT_TURN_END_KEYWORD } from '../../../constants/keywordMarks.ts'
import { KeywordMark } from '../KeywordMark.tsx'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import './card-sigil.css'

type CardType = CardDefinition['type']
type SigilProps = { type: CardType; labels: GameText['cardFrame'] }

const SIGILS = {
  [CARD_TYPES.UNIT]: { image: 'hood.png', symbol: '⚔' },
  [CARD_TYPES.SPELL]: { image: null, symbol: '✦' },
  [CARD_TYPES.EQUIPMENT]: { image: 'breastplate.png', symbol: '◆' },
  [CARD_TYPES.PROJECT]: { image: 'map.png', symbol: '▣' },
}

export function CardSigil({ type, labels }: SigilProps) {
  const [failedImage, setFailedImage] = useState<string>()
  const { image, symbol } = SIGILS[type]
  const label = labels.types[type]

  return <span className="card-sigil" role="img" aria-label={label} title={label}>
    {image && failedImage !== image
      ? <img src={import.meta.env.BASE_URL + 'assets/icons/' + image} alt="" draggable={false}
          data-invert={type !== CARD_TYPES.EQUIPMENT || undefined} onError={() => setFailedImage(image)} />
      : <span>{symbol}</span>}
  </span>
}

export function CardCostBadge({ cost, discardAtTurnEnd, ...sigil }: SigilProps & { cost: number; discardAtTurnEnd?: boolean }) {
  return <span className="card-cost-badge">
    <span className="card-cost-badge__value" aria-label={sigil.labels.cost + ' ' + cost}>
      <b data-digits={String(cost).length}>{cost}</b>
      {discardAtTurnEnd && <KeywordMark id={DISCARD_AT_TURN_END_KEYWORD} />}
    </span>
    <CardSigil {...sigil} />
  </span>
}
