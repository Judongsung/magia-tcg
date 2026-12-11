import { useState } from 'react'
import { ENCOUNTER_STAGE } from '../../../constants/adventure.ts'
import { DECK_DIFFICULTY, DECK_ISSUES, DECK_LIMITS } from '../../../constants/decks.ts'
import { cardsById } from '../../../game/cards/registry.ts'
import type { OpponentDeckSource } from '../../../game/decks/definition.ts'
import { encounterDifficulty, validOpponentDeck, validOpponentRoles, type EncounterStage, type OpponentRoles } from '../../../game/decks/opponentRoles.ts'
import { OpponentDifficultySelect } from './OpponentDifficultySelect.tsx'
import type { GameText } from '../../../locales/types.ts'

export function OpponentRoleEditor({ roles, decks, text, act, nameOf, onSave, onBack }: {
  roles: OpponentRoles; decks: readonly OpponentDeckSource[]; text: GameText; act: string
  nameOf: (deck: OpponentDeckSource) => string
  onSave: (roles: OpponentRoles) => Promise<void>
  onBack: () => void
}) {
  const [pending, setPending] = useState(roles)
  const [saving, setSaving] = useState(false)
  const copy = text.development
  const valid = validOpponentRoles(pending, decks, cardsById)

  function selectEncounter(stage: EncounterStage, id: string) {
    setPending(previous => ({ ...previous, adventure: { ...previous.adventure, [stage]: id } }))
  }

  function setFreeBattle(id: string, checked: boolean) {
    setPending(previous => ({
      ...previous, freeBattle: checked ? [...previous.freeBattle, id] : previous.freeBattle.filter(entry => entry !== id),
    }))
  }

  async function save() {
    setSaving(true)

    try {
      await onSave(pending)
    } finally {
      setSaving(false)
    }
  }

  return <form className="opponent-decks__roles" onSubmit={event => {
    event.preventDefault()
    if (valid && !saving) void save()
  }}>
    <fieldset disabled={saving}>
      <legend>{text.title.roguelike} · {act}</legend>
      {Object.values(ENCOUNTER_STAGE).map(stage => (
        <div key={stage} className="opponent-decks__encounter"><label>
          {text.adventure[stage]}
          <select value={pending.adventure[stage]} onChange={event => selectEncounter(stage, event.target.value)}>
            {decks.map(deck => <option key={deck.id} value={deck.id}
              disabled={stage === ENCOUNTER_STAGE.BOSS && (!pending.freeBattle.includes(deck.id) || deck.difficulty !== DECK_DIFFICULTY.HELLFIRE)}>
              {nameOf(deck)}
            </option>)}
          </select>
        </label>
          <OpponentDifficultySelect label={copy.encounterDifficulty} text={text} difficulty={encounterDifficulty(pending, stage)}
            onChange={level => setPending(previous => ({ ...previous,
              adventureDifficulty: { ...previous.adventureDifficulty, [stage]: level },
            }))} />
        </div>
      ))}
      <p>{copy.bossNeedsHellfire}</p>
    </fieldset>
    <fieldset disabled={saving}>
      <legend>{text.title.freeBattle}</legend>
      {decks.map(deck => {
        const checked = pending.freeBattle.includes(deck.id)
        const eligible = validOpponentDeck(deck, cardsById, true)

        return <label key={deck.id} className="opponent-decks__role-check">
          <input type="checkbox" checked={checked} disabled={!checked && !eligible}
            onChange={event => setFreeBattle(deck.id, event.target.checked)} />
          {nameOf(deck)}
        </label>
      })}
      <p>{copy.requiredSize.replace('{count}', String(DECK_LIMITS[DECK_ISSUES.SIZE]))}</p>
    </fieldset>
    <div className="opponent-decks__role-actions">
      {!valid && <span role="status">{copy.invalid}</span>}
      <button type="submit" className="menu-button menu-button--compact" disabled={!valid || saving}>{copy.save}</button>
      <button type="button" className="menu-button menu-button--compact" disabled={saving} onClick={onBack}>{text.title.previous}</button>
    </div>
  </form>
}
