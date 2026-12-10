import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'

export function EffectChoiceDialog({ title, prompt, modal, onCancel, children, actions }: {
  title: string; prompt?: ReactNode; modal: boolean; onCancel?: () => void; children: ReactNode; actions?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const promptId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current!

    if (modal) dialog.showModal()
    else dialog.show()

    return () => dialog.close()
  }, [modal])

  return <dialog ref={ref} className="arena-dialog arena-effect-choices" aria-label={title}
    aria-describedby={prompt ? promptId : undefined}
    onCancel={event => { event.preventDefault(); onCancel?.() }}>
    <h2>{title}</h2>
    {prompt && <p id={promptId} className="arena-effect-choices__prompt" aria-live="polite">{prompt}</p>}
    <div className="arena-effect-choices__options">{children}</div>
    {actions}
  </dialog>
}
