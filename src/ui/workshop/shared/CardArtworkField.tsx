import { useEffect, useRef, useState, type ChangeEvent, type RefObject } from 'react'
import { CENTERED_ART } from '../../../constants/artwork.ts'
import { CARD_ART_FILE_TYPES } from '../../../constants/workshop.ts'
import type { CardDraftArtwork } from '../../../data/workshop/cardDraft.ts'
import { readCardArtwork } from '../../../data/workshop/images/readCardArtwork.ts'
import type { CardArtCrop } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'
import { ArtViewport } from '../../shared/artwork/ArtViewport.tsx'
import { useBackdropDismiss } from '../../shared/overlays/useBackdropDismiss.ts'

interface CardArtworkFieldProps {
  artwork?: CardDraftArtwork
  frame: RefObject<HTMLSpanElement | null>
  name: string
  text: GameText
  onChange: (artwork: CardDraftArtwork) => void
}

export function CardArtworkField({ artwork, frame, name, text, onChange }: CardArtworkFieldProps) {
  const labels = text.workshop
  const input = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const pendingImport = useRef<AbortController>(null)
  const backdropDismiss = useBackdropDismiss()
  const [importing, setImporting] = useState(false)
  const [failed, setFailed] = useState(false)
  const [aspectRatio, setAspectRatio] = useState<number>()
  const [view, setView] = useState<CardArtCrop>(CENTERED_ART)

  useEffect(() => () => pendingImport.current?.abort(), [])

  async function importArt(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]

    if (!file) return

    const request = new AbortController()

    pendingImport.current?.abort()
    pendingImport.current = request
    event.currentTarget.value = ''
    setFailed(false)
    setImporting(true)

    try {
      const imported = await readCardArtwork(file)

      if (!request.signal.aborted) onChange(imported)
    } catch (error) {
      console.error('Could not import card artwork', error)
      if (!request.signal.aborted) setFailed(true)
    } finally {
      if (!request.signal.aborted) {
        pendingImport.current = null
        setImporting(false)
      }
    }
  }

  function openCrop() {
    const area = frame.current

    if (!artwork || !area?.clientWidth || !area.clientHeight) return

    setAspectRatio(area.clientWidth / area.clientHeight)
    setView(artwork.crop)
    backdropDismiss.reset()
    dialog.current?.showModal()
  }

  function applyCrop() {
    if (!artwork) return

    onChange({ ...artwork, crop: view })
    dialog.current?.close()
  }

  return <div className="card-workshop__wide">
    <div className="card-workshop__actions">
      <input ref={input} type="file" accept={CARD_ART_FILE_TYPES.join(',')} hidden onChange={importArt} />
      <button type="button" className="menu-button" disabled={importing} onClick={() => input.current?.click()}>{labels.importArt}</button>
      <button type="button" className="menu-button" disabled={!artwork || importing} onClick={openCrop}>{labels.adjustArt}</button>
    </div>
    {failed && <p className="card-workshop__art-error" role="alert">{labels.importArtError}</p>}
    <dialog className="art-viewer" ref={dialog} aria-label={labels.adjustArt} {...backdropDismiss.bindings}
      onClose={event => { if (!event.currentTarget.open) setAspectRatio(undefined) }}>
      {artwork && aspectRatio !== undefined && <ArtViewport src={artwork.url} name={name} labels={text.catalog}
        view={view} setView={setView} cropAspectRatio={aspectRatio} />}
      <form method="dialog" className="art-viewer__actions">
        <button type="submit" className="menu-button">{text.catalog.closeArt}</button>
        <button type="button" className="menu-button" onClick={applyCrop}>{labels.applyArt}</button>
      </form>
    </dialog>
  </div>
}
