import { useLayoutEffect, useRef } from 'react'

export function BattleResultDialog({ title, actionLabel, onContinue, notice }: {
  title: string; actionLabel: string; onContinue?: () => void; notice?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const dialog = ref.current!

    dialog.showModal()

    return () => dialog.close()
  }, [])

  return <dialog ref={ref} className="arena-dialog arena-result" aria-label={title}
    onCancel={onContinue ? event => event.preventDefault() : undefined}>
    <h2>{title}</h2>
    {notice && <p role="alert">{notice}</p>}
    <button className="menu-button" type="button" onClick={onContinue ?? (() => ref.current?.close())}>
      {actionLabel}
    </button>
  </dialog>
}
