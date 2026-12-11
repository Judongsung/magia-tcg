import { battlePowerText } from '../../../locales/battleAbility.ts'
import { findHero } from '../../../game/heroes/registry.ts'
import { BattleCardViewContext } from '../../shared/cards/battleCardViewContext.ts'
import { LOG_SUBJECT } from '../../../constants/battle/events.ts'
import type { BattleState } from '../../../game/battle/types.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardFrame } from '../../shared/cards/CardFrame.tsx'
import { HeroPowerDetails } from '../../decks/portrait/HeroPowerDetails.tsx'
import { UnidentifiedFace } from '../board/CardFace.tsx'
import type { OpponentPlay } from './useBattlePresentation.ts'
import { useContext } from 'react'

export function OpponentPlayPreview({ opponentPlay, state, text }: {
  opponentPlay: OpponentPlay
  state: BattleState
  text: GameText
}) {
  const { cards } = useContext(BattleCardViewContext)!
  const labels = text.battle

  return <aside className="arena-opponent-play" role="status">
    <strong>{opponentPlay.type === LOG_SUBJECT.POWER ? labels.opponentUsedPower : labels.opponentPlayed}</strong>
    {opponentPlay.type === LOG_SUBJECT.POWER
      ? <HeroPowerDetails heroId={opponentPlay.id} text={text} copy={battlePowerText(state, 1, findHero(opponentPlay.id)!, text)} />
      : opponentPlay.concealedCost !== undefined ? <UnidentifiedFace cost={opponentPlay.concealedCost} text={text} />
      : <CardFrame owner={1} card={cards.get(opponentPlay.id)!} text={text} />}
  </aside>
}
