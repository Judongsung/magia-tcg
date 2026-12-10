import { useCallback, useId, useState, type ComponentPropsWithoutRef } from 'react'
import { HoverPopup } from '../../shared/overlays/HoverPopup.tsx'

type WorkshopActionButtonProps = ComponentPropsWithoutRef<'button'> & { hint: string }

export function WorkshopActionButton({ hint, children, ...button }: WorkshopActionButtonProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const hintId = useId()
  const dismiss = useCallback(() => setAnchor(null), [])

  return <>
    <button type="button" className="menu-button" {...button} aria-describedby={anchor ? hintId : undefined}
      onPointerEnter={event => {
        if (event.pointerType !== 'touch') setAnchor(event.currentTarget)
      }} onPointerLeave={dismiss} onFocus={event => setAnchor(event.currentTarget)} onBlur={dismiss}>
      {children}
    </button>
    {anchor && <HoverPopup id={hintId} anchor={anchor} className="card-workshop__tooltip" onDismiss={dismiss}>{hint}</HoverPopup>}
  </>
}
