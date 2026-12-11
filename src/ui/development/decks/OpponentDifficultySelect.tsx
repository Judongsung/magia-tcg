import { DIFFICULTY_PREVIEWS } from '../../../constants/battle/ai.ts'
import { DECK_DIFFICULTY, type DeckDifficulty } from '../../../constants/decks.ts'
import { isDeckDifficulty } from '../../../game/decks/definition.ts'
import type { GameText } from '../../../locales/types.ts'

export function OpponentDifficultySelect({ label, difficulty, text, onChange }: {
  label: string; difficulty: DeckDifficulty; text: GameText; onChange: (level: DeckDifficulty) => void
}) {
  return <label className="opponent-decks__difficulty">{label}
    <select value={difficulty} onChange={event => {
      const level = event.target.value

      if (isDeckDifficulty(level)) onChange(level)
    }}>
      {Object.values(DECK_DIFFICULTY).map(level => <option key={level} value={level}>
        {text.deckDifficulties[level]} · {text.development.previewLimit.replace('{count}', String(DIFFICULTY_PREVIEWS[level]))}
      </option>)}
    </select>
  </label>
}
