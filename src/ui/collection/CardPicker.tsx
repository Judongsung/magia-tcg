import { useId, useLayoutEffect, useRef } from 'react'
import type { CardDefinition } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { CardLibrary } from './CardLibrary.tsx'
import { TitlePanel } from '../title/TitlePanel.tsx'
import { DialogCloseButton } from '../shared/overlays/DialogCloseButton.tsx'

export function CardPicker({ cards, heading, text, onPick, onClose }: {
  cards: readonly CardDefinition[]; heading: string; text: GameText; onPick: (id: string) => void; onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingId = useId()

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
        <h2 id={headingId}>{heading}</h2>
        <DialogCloseButton label={text.title.cancel} />
      </header>
      <CardLibrary cards={cards} text={text} showGeneratedFilter onPick={card => {
        dialogRef.current?.close()
        onPick(card.id)
      }} />
    </section>
  </TitlePanel>
}
