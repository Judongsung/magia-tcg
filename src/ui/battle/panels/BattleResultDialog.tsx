import { useLayoutEffect, useRef } from 'react'
import type { GameText } from '../../../locales/types.ts'
import { useBackdropDismiss } from '../../shared/overlays/useBackdropDismiss.ts'

export function BattleResultDialog({ title, actionLabel, onContinue, notice, labels, onViewHistory }: {
  title: string; actionLabel: string; onContinue?: () => void; notice?: string
  labels: GameText['battle']; onViewHistory: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const backdrop = useBackdropDismiss()

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  function viewHistory() {
    ref.current?.close()
    onViewHistory()
  }

  return <dialog ref={ref} className="arena-dialog arena-result" aria-label={title} {...backdrop.bindings}>
    {onContinue && <button className="arena-icon-button arena-result__close" type="button"
      aria-label={labels.close} onClick={() => ref.current?.close()}>×</button>}
    <h2>{title}</h2>
    {notice && <p role="alert">{notice}</p>}
    <div className="arena-result__actions">
      <button className="menu-button" type="button" onClick={viewHistory}>{labels.fullHistory}</button>
      <button className="menu-button" type="button" onClick={onContinue ?? (() => ref.current?.close())}>{actionLabel}</button>
    </div>
  </dialog>
}
