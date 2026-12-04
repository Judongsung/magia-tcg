import { useId, useLayoutEffect, useRef } from 'react'
import type { GameText } from '../../../locales/types.ts'
import { useBackdropDismiss } from '../../shared/overlays/useBackdropDismiss.ts'

export function BattleLeaveDialog({ labels, onLeave, onCancel }: {
  labels: GameText['battle']; onLeave: () => void; onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const descriptionId = useId()
  const backdrop = useBackdropDismiss()

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="arena-dialog arena-leave" role="alertdialog" aria-label={labels.leaveBoard}
    aria-describedby={descriptionId} {...backdrop.bindings} onClose={event => {
      if (!event.currentTarget.open) onCancel()
    }}>
    <h2>{labels.leaveBoard}</h2>
    <p id={descriptionId}>{labels.leaveBoardWarning}</p>
    <form className="arena-leave__actions" method="dialog">
      <button className="menu-button" type="button" onClick={onLeave}>{labels.leaveBoard}</button>
      <button className="menu-button" type="submit" autoFocus>{labels.cancel}</button>
    </form>
  </dialog>
}
