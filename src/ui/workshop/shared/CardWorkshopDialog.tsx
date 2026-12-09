import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useBackdropDismiss } from '../../shared/overlays/useBackdropDismiss.ts'

export function CardWorkshopDialog({ title, message, onCancel, children }: {
  title: string
  message?: string
  onCancel: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const backdrop = useBackdropDismiss()

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="title-panel card-workshop__dialog" aria-labelledby={titleId}
    {...backdrop.bindings} onCancel={event => {
      event.preventDefault()
      onCancel()
    }} onClose={event => {
      if (!event.currentTarget.open) onCancel()
    }}>
    <h2 id={titleId}>{title}</h2>
    {message && <p role="alert">{message}</p>}
    <div className="card-workshop__dialog-actions">{children}</div>
  </dialog>
}
