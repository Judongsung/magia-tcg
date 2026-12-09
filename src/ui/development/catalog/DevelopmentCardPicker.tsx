import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { DevelopmentCatalog } from '../../../data/developmentCatalog.ts'
import { resolveAbilityText } from '../../../locales/abilityTemplate.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardLibrary } from '../../collection/CardLibrary.tsx'
import { TitlePanel } from '../../title/TitlePanel.tsx'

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
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [library] = useState(() => ({ cards: entries.map(entry => entry.definition), text: pickerText(entries, text) }))

  useLayoutEffect(() => {
    const dialog = dialogRef.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  return <TitlePanel ref={dialogRef} className="catalog-panel" aria-labelledby={headingId} onClose={event => {
    if (!event.currentTarget.open) onClose()
  }}>
    <section className="catalog-page">
      <header className="catalog-heading">
        <h2 id={headingId}>{text.development.pickCardFromCatalog}</h2>
        <form method="dialog"><button className="menu-button">{text.title.cancel}</button></form>
      </header>
      <CardLibrary {...library} showGeneratedFilter onPick={card => {
        dialogRef.current?.close()
        onPick(card.id)
      }} />
    </section>
  </TitlePanel>
}
