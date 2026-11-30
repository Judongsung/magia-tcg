import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function EffectChoiceDialog({ title, modal, onCancel, children, actions }: {
  title: string; modal: boolean; onCancel?: () => void; children: ReactNode; actions?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const dialog = ref.current!

    if (modal) dialog.showModal()
    else dialog.show()

    return () => dialog.close()
  }, [modal])

  return <dialog ref={ref} className="arena-dialog arena-effect-choices" aria-label={title}
    onCancel={event => { event.preventDefault(); onCancel?.() }}>
    <h2>{title}</h2>
    <div className="arena-effect-choices__options">{children}</div>
    {actions}
  </dialog>
}
