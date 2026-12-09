import { useMemo, useState, type ReactNode } from 'react'
import { DECK_ISSUES, DECK_LIMITS, DECK_MODE } from '../../../constants/decks.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { BattleDeck, CardCountChange, DeckCardEntry, DeckIssue } from '../../../game/decks/definition.ts'
import { canBuildWith, changeCardCount, deckIssue } from '../../../game/decks/rules.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardLibrary } from '../../collection/CardLibrary.tsx'
import { DeckSidebar } from '../sidebar/DeckSidebar.tsx'
import '../free-battle.css'

interface DeckCardEditorProps {
  deck: BattleDeck
  sideLabel: string
  text: GameText
  definitions: ReadonlyMap<string, CardDefinition>
  workshopCardIds: ReadonlySet<string>
  mode?: (typeof DECK_MODE)[keyof typeof DECK_MODE]
  nameField?: ReactNode
  deckDetails?: ReactNode
  headingId?: string
  saveLabel: string
  saveConstraint?: (entries: DeckCardEntry[]) => string | undefined
  onSave: (entries: DeckCardEntry[]) => void | Promise<void>
  onBack: () => void
}

export function DeckCardEditor({ deck, sideLabel, text, definitions, workshopCardIds,
  mode = DECK_MODE.STANDARD, nameField, deckDetails, headingId, saveLabel, saveConstraint, onSave, onBack }: DeckCardEditorProps) {
  const [entries, setEntries] = useState(deck.cards)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const pool = useMemo(() => [...definitions.values()].filter(card => canBuildWith(card, deck.faction, mode)),
    [definitions, deck.faction, mode])
  const issue = deckIssue(entries, deck.faction, definitions, mode)
  const constraint = saveConstraint?.(entries)
  const cardCounts = new Map(entries.map(({ cardId, count }) => [cardId, count]))

  function explain(issue: DeckIssue) {
    const label = text.freeBattle.issues[issue]

    return issue === DECK_ISSUES.INELIGIBLE || issue === DECK_ISSUES.INVALID ? label : label.replace('{limit}', String(DECK_LIMITS[issue]))
  }

  function change(cardId: string, delta: CardCountChange) {
    if (saving) return

    const next = changeCardCount(entries, cardId, delta)
    const issue = delta === 1 && deckIssue(next, deck.faction, definitions, mode)

    if (issue) {
      setMessage(explain(issue))
      return
    }
    setMessage('')
    setEntries(next)
  }

  async function finish() {
    setSaving(true)
    setMessage('')

    try {
      await onSave(entries)
    } catch (error) {
      console.error('Could not save deck', deck.id, error)
      setMessage(text.freeBattle.saveError)
    } finally {
      setSaving(false)
    }
  }

  return <section className="free-battle free-battle--editing">
    <div className="free-battle__match">
      <h2 id={headingId}>{text.freeBattle.edit}</h2>
      <CardLibrary cards={pool} text={text} workshopCardIds={workshopCardIds}
        showGeneratedFilter={mode === DECK_MODE.CHALLENGE} cardCounts={cardCounts} onPick={card => change(card.id, 1)} />
    </div>
    <div className="free-battle__rail">
      <DeckSidebar deck={{ ...deck, cards: entries }} sideLabel={sideLabel} text={text} definitions={definitions}
        nameField={nameField} deckDetails={deckDetails} cardLimit={mode === DECK_MODE.ADVENTURE ? null : DECK_LIMITS[DECK_ISSUES.SIZE]}
        onRemove={id => change(id, -1)} />
      <p className="deck-editor-status" role="status">{message || (issue ? explain(issue) : constraint)}</p>
      <button type="button" className="menu-button" disabled={saving || issue !== null || Boolean(constraint)}
        onClick={() => void finish()}>{saveLabel}</button>
      <button type="button" className="menu-button" disabled={saving} onClick={onBack}>{text.title.previous}</button>
    </div>
  </section>
}
