import { useState } from 'react'
import type { DevelopmentCatalog } from '../../../workshop/developmentCatalog.ts'
import { resolveAbilityText } from '../../../locales/abilityTemplate.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardPicker } from '../../collection/CardPicker.tsx'

function pickerText(entries: DevelopmentCatalog['cards'], text: GameText): GameText {
  const cards = Object.fromEntries(entries.map(({ definition, copy }) => {
    try {
      return [definition.id, resolveAbilityText(copy, definition, text, definition.id)]
    } catch (error) {
      console.error('Could not preview development card', definition.id, error)

      return [definition.id, { ...copy, keywordIds: [] }]
    }
  }))

  return { ...text, cards }
}

export function DevelopmentCardPicker({ entries, text, onPick, onClose }: {
  entries: DevelopmentCatalog['cards']; text: GameText; onPick: (id: string) => void; onClose: () => void
}) {
  const [library] = useState(() => ({ cards: entries.map(entry => entry.definition), text: pickerText(entries, text) }))

  return <CardPicker {...library} heading={text.development.pickCardFromCatalog} onPick={onPick} onClose={onClose} />
}
