import { useState } from 'react'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { UserDeck } from '../../../game/decks/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { DeckCardEditor } from './DeckCardEditor.tsx'

interface DeckEditorProps {
  deck: UserDeck
  sideLabel: string
  text: GameText
  definitions: ReadonlyMap<string, CardDefinition>
  workshopCardIds: ReadonlySet<string>
  onSave: (deck: UserDeck) => void
  onBack: () => void
}

export function DeckEditor({ deck, sideLabel, text, definitions, workshopCardIds, onSave, onBack }: DeckEditorProps) {
  const [name, setName] = useState(deck.userName)

  return <DeckCardEditor deck={deck} sideLabel={sideLabel} text={text} definitions={definitions} workshopCardIds={workshopCardIds}
    headingId="heading-freeBattle" saveLabel={text.freeBattle.done}
    nameField={<input aria-label={text.freeBattle.deckName} value={name} onChange={event => setName(event.target.value)} />}
    onSave={cards => onSave({ ...deck, userName: name.trim() || deck.userName, cards })} onBack={onBack} />
}
