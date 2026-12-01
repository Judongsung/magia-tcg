import { useMemo, useState } from 'react'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { CardCountChange, UserDeck, DeckIssue } from '../../game/decks/definition.ts'
import { DECK_LIMITS, DECK_ISSUES } from '../../constants/decks.ts'
import { canBuildWith, changeCardCount, deckIssue } from '../../game/decks/rules.ts'
import type { GameText } from '../../locales/types.ts'
import { CardLibrary } from '../collection/CardLibrary.tsx'
import { DeckSidebar } from './DeckSidebar.tsx'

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
  const [entries, setEntries] = useState(deck.cards)
  const [name, setName] = useState(deck.userName)
  const [message, setMessage] = useState('')
  const pool = useMemo(() => [...definitions.values()].filter(card => canBuildWith(card, deck.faction)), [definitions, deck.faction])
  const currentIssue = deckIssue(entries, deck.faction, definitions)
  const cardCounts = new Map(entries.map(({ cardId, count }) => [cardId, count]))

  function explain(issue: DeckIssue) {
    const label = text.freeBattle.issues[issue]

    return issue === DECK_ISSUES.INELIGIBLE || issue === DECK_ISSUES.INVALID ? label : label.replace('{limit}', String(DECK_LIMITS[issue]))
  }

  function change(cardId: string, delta: CardCountChange) {
    const next = changeCardCount(entries, cardId, delta)
    const issue = delta === 1 && deckIssue(next, deck.faction, definitions)

    if (issue) {
      setMessage(explain(issue))

      return
    }
    setMessage('')
    setEntries(next)
  }

  function finish() {
    try {
      onSave({ ...deck, userName: name.trim() || deck.userName, cards: entries })
    } catch (error) {
      console.error('Could not save deck', deck.id, error)
      setMessage(text.freeBattle.saveError)
    }
  }

  return (
    <section className="free-battle free-battle--editing">
      <div className="free-battle__match">
        <h2 id="heading-freeBattle">{text.freeBattle.edit}</h2>
        <CardLibrary cards={pool} text={text} workshopCardIds={workshopCardIds}
          cardCounts={cardCounts} onPick={card => change(card.id, 1)} />
      </div>
      <div className="free-battle__rail">
        <DeckSidebar deck={{ ...deck, cards: entries }} sideLabel={sideLabel} text={text} definitions={definitions}
          nameField={<input aria-label={text.freeBattle.deckName} value={name} onChange={event => setName(event.target.value)} />}
          onRemove={id => change(id, -1)} />
        <p className="deck-editor-status" role="status">{message || (currentIssue && explain(currentIssue))}</p>
        <button type="button" className="menu-button" disabled={currentIssue !== null} onClick={finish}>{text.freeBattle.done}</button>
        <button type="button" className="menu-button" onClick={onBack}>{text.title.previous}</button>
      </div>
    </section>
  )
}
