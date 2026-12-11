import { PLAYER_INDEX } from '../../constants/battle/rules.ts'
import { challenges, getChallenge } from '../../catalog/challenges/index.ts'
import type { DeckSelection } from '../../storage/decks/selection.ts'
import type { IncludedWorkshopCards } from '../../workshop/includedCards.ts'
import { challengeOpponentDeck, prepareChallenge } from '../../game/challenges/battle.ts'
import type { GameText } from '../../locales/types.ts'
import { BattleSetup } from '../decks/BattleSetup.tsx'

const opponents = challenges.map(challengeOpponentDeck)

export default function ChallengeSetup({ text, initialSelection, onBackToTitle, onStart }: {
  text: GameText
  initialSelection?: DeckSelection
  onBackToTitle: () => void
  onStart: (challenge: ReturnType<typeof prepareChallenge>, cards: IncludedWorkshopCards) => void
}) {
  return <BattleSetup heading={text.title.challenge} text={text} onBackToTitle={onBackToTitle} challengeOpponents={opponents}
    initialSelection={initialSelection}
    onStart={(decks, cards) => {
      const challenge = getChallenge(decks[PLAYER_INDEX.OPPONENT].id)

      onStart(prepareChallenge(challenge, decks[PLAYER_INDEX.PLAYER]), cards)
    }} />
}
