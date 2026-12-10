import { useRef } from 'react'
import { PNG_MIME_TYPE } from '../../../constants/assets.ts'
import { WorkshopActionButton } from './WorkshopActionButton.tsx'

export function ImageImportButton({ label, hint, onPick }: { label: string; hint?: string; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const openFilePicker = () => input.current?.click()

  return <>
    <input ref={input} type="file" accept={PNG_MIME_TYPE} hidden onChange={event => {
      const file = event.currentTarget.files?.[0]

      event.currentTarget.value = ''
      if (file) onPick(file)
    }} />
    {hint
      ? <WorkshopActionButton hint={hint} onClick={openFilePicker}>{label}</WorkshopActionButton>
      : <button type="button" className="menu-button" onClick={openFilePicker}>{label}</button>}
  </>
}
