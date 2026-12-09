import { useCallback, useState } from 'react'
import { HoverPopup } from '../../shared/overlays/HoverPopup.tsx'

export function GameInclusionCheckbox({ checked, label, hint, onChange }: {
  checked: boolean; label: string; hint: string; onChange: (checked: boolean) => void
}) {
  const [anchor, setAnchor] = useState<HTMLInputElement | null>(null)
  const dismiss = useCallback(() => setAnchor(null), [])

  return <>
    <input type="checkbox" checked={checked} aria-label={label}
      onChange={event => onChange(event.currentTarget.checked)}
      onPointerEnter={event => {
        if (event.pointerType !== 'touch') setAnchor(event.currentTarget)
      }} onPointerLeave={dismiss} onFocus={event => setAnchor(event.currentTarget)} onBlur={dismiss} />
    {anchor && <HoverPopup anchor={anchor} className="card-workshop__tooltip" onDismiss={dismiss}>{hint}</HoverPopup>}
  </>
}
