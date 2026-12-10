import { expectedUnitStats } from '../../../locales/battleAbility.ts'
import { CARD_TAG } from '../../../constants/cards/definition.ts'
import type { BattleState } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardFrame } from '../../shared/cards/CardFrame.tsx'
import { CardHoverPopup, CardHoverPreview } from '../../shared/cards/hover/CardHoverPreview.tsx'
import type { BattleHoverTarget } from './useBattleHover.ts'

export function BattleHover({ hover, state, text, dismissHover }: {
  hover: BattleHoverTarget
  state: BattleState
  text: GameText
  dismissHover: () => void
}) {
  const unidentified = { id: CARD_TAG.UNIDENTIFIED, ...text.keywords[CARD_TAG.UNIDENTIFIED] }
  const hoveredHandCard = hover.concealedCost === undefined && hover.handInstanceId !== undefined
    ? state.players[hover.owner].hand.find(entry => entry.instanceId === hover.handInstanceId) : undefined

  return hover.concealedCost === undefined
    ? <CardHoverPreview {...hover} text={text} onDismiss={dismissHover}
      stats={hoveredHandCard ? expectedUnitStats(state, hover.owner, hover.card, hoveredHandCard) : hover.stats} />
    : <CardHoverPopup anchor={hover.anchor} onDismiss={dismissHover} keywords={[unidentified]}>
      <CardFrame concealedCost={hover.concealedCost} text={text} copy={{
        name: unidentified.name,
        text: unidentified.name,
        textParts: [{ keywordId: unidentified.id, name: unidentified.name }],
      }} />
    </CardHoverPopup>
}
