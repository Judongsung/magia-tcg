import { useId } from 'react'
import type { GameText } from '../../../locales/types.ts'

const PREFIX_PLACEHOLDER = '{prefix}'

export function OfficialIdField({ prefix, suffix, id, text, onChange }: {
  prefix: string; suffix: string; id?: string; text: GameText; onChange: (suffix: string) => void
}) {
  const inputId = useId()
  const hintId = useId()
  const labels = text.development

  return <div className="card-workshop__wide">
    <label htmlFor={inputId}>{labels.officialId}</label>
    <input id={inputId} value={suffix} aria-describedby={hintId} aria-invalid={Boolean(suffix && !id)}
      autoCapitalize="none" spellCheck={false} onChange={event => onChange(event.currentTarget.value)} />
    <small id={hintId}>{id ?? labels.officialIdHint.replace(PREFIX_PLACEHOLDER, () => prefix)}</small>
  </div>
}
