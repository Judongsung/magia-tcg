import { useRef, useState } from 'react'
import { CENTERED_ART } from '../../constants/artwork.ts'
import type { CardArtCrop } from '../../game/cards/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { ArtViewport } from '../shared/artwork/ArtViewport.tsx'
import { useBackdropDismiss } from '../shared/overlays/useBackdropDismiss.ts'

export function ArtViewer({ src, name, labels }: { src?: string; name: string; labels: GameText['catalog'] }) {
  const viewer = useRef<HTMLDialogElement>(null)
  const backdropDismiss = useBackdropDismiss()
  const [view, setView] = useState<CardArtCrop>(CENTERED_ART)
  const [visible, setVisible] = useState(false)

  function open() {
    setView(CENTERED_ART)
    setVisible(true)
    backdropDismiss.reset()
    viewer.current?.showModal()
  }

  return <>
    <button type="button" className="menu-button" onClick={open}>{labels.enlargeArt}</button>
    <dialog className="art-viewer" ref={viewer} aria-label={name} {...backdropDismiss.bindings}
      onClose={event => {
        event.stopPropagation()
        if (!event.currentTarget.open) setVisible(false)
      }} onCancel={event => event.stopPropagation()}>
      {visible && <ArtViewport src={src} name={name} labels={labels} view={view} setView={setView} />}
      <form method="dialog"><button className="menu-button">{labels.closeArt}</button></form>
    </dialog>
  </>
}
