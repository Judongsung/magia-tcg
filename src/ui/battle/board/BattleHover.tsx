import { useMemo } from 'react'
import { PLAYER_INDEX } from '../../../constants/battle/rules.ts'
import { getStatModifiers } from '../../../game/battle/board/statBreakdown.ts'
import { statModifierGroups } from './statModifierGroups.ts'
import { StatModifierNotes } from './StatModifierNotes.tsx'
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
  const player = hover.concealedCost === undefined ? state.players[hover.owner] : undefined
  const unit = hover.concealedCost === undefined
    ? player?.board.find(entry => entry?.instanceId === hover.instanceId) : undefined
  const groups = useMemo(() => unit ? statModifierGroups(getStatModifiers(state, unit, PLAYER_INDEX.PLAYER)) : [], [state, unit])
  const hand = hover.concealedCost === undefined && hover.currentCost !== undefined
    ? player?.hand.find(entry => entry.instanceId === hover.instanceId) : undefined

  return hover.concealedCost === undefined
    ? <CardHoverPreview {...hover} discardAtTurnEnd={hand?.discardAtTurnEnd} text={text} onDismiss={dismissHover}
      extraNotes={groups.length ? <StatModifierNotes groups={groups} text={text} /> : undefined}
      stats={hand ? expectedUnitStats(state, hover.owner, hover.card, hand) : unit ?? undefined} />
    : <CardHoverPopup anchor={hover.anchor} onDismiss={dismissHover} keywords={[unidentified]}>
      <CardFrame concealedCost={hover.concealedCost} text={text} copy={{
        name: unidentified.name,
        text: unidentified.name,
        textParts: [{ keywordId: unidentified.id, name: unidentified.name }],
      }} />
    </CardHoverPopup>
}
