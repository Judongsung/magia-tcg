import { useRef } from 'react'
import { PNG_MIME_TYPE } from '../../../constants/assets.ts'

export function ImageImportButton({ label, onPick }: { label: string; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)

  return <>
    <input ref={input} type="file" accept={PNG_MIME_TYPE} hidden onChange={event => {
      const file = event.currentTarget.files?.[0]

      event.currentTarget.value = ''
      if (file) onPick(file)
    }} />
    <button type="button" className="menu-button" onClick={() => input.current?.click()}>{label}</button>
  </>
}
