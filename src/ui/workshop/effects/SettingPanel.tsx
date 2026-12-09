import { useId, type ReactNode } from 'react'
import type { GameText } from '../../../locales/types.ts'
import type { DescriptionPreview } from '../../../data/workshop/effects/effectCopy.ts'
import { KeywordText } from '../../shared/KeywordText.tsx'

export function SelectField({ label, value, options, names, onChange }: {
  label: string; value?: string; options: readonly string[]; names: Record<string, string>; onChange: (value: string) => void
}) {
  return <label>{label}<select value={value} onChange={event => onChange(event.currentTarget.value)}>
    {value && !options.includes(value) && <option value={value}>{names[value] ?? value}</option>}
    {options.map(key => <option key={key} value={key}>{names[key] ?? key}</option>)}
  </select></label>
}

interface SettingPanelProps {
  title: string
  open: boolean
  onToggle: () => void
  onRemove: () => void
  removeLabel: string
  children: ReactNode
  invalid?: boolean
  drag?: { id: string; label: string; target: boolean }
}

export function SettingPanel({ title, open, onToggle, onRemove, removeLabel, children, invalid, drag }: SettingPanelProps) {
  const body = useId()

  return <article className="workshop-setting" data-reorder-id={drag?.id} data-drop-target={drag?.target || undefined}
    data-invalid={invalid || undefined}>
    <header className="workshop-setting__header">
      {drag && <span data-reorder-handle title={drag.label} aria-label={drag.label}>⠿</span>}
      <button type="button" className="workshop-setting__toggle" aria-expanded={open} aria-controls={body} onClick={onToggle}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <strong>{title}</strong>
      </button>
      <button type="button" className="workshop-setting__remove" aria-label={removeLabel} onClick={onRemove}>×</button>
    </header>
    <div className="workshop-setting__body" id={body} hidden={!open}>{children}</div>
  </article>
}

export function DescriptionField({ label, source, edited, preview, text, onChange }: {
  label: string; source: string; edited: boolean; preview: DescriptionPreview
  text: GameText; onChange: (source: string | undefined) => void
}) {
  const labels = text.workshopEffects

  return <>
    <label>{label}<textarea rows={2} value={source} onChange={event => onChange(event.currentTarget.value)} /></label>
    {edited && <button type="button" onClick={() => onChange(undefined)}>{labels.reset}</button>}
    {preview.error ? <p role="alert">{labels.invalid} {preview.error}</p> : <output><KeywordText {...preview} /></output>}
  </>
}

export function OptionalNumber({ label, value, min = 1, max = Number.MAX_SAFE_INTEGER, onChange }: {
  label: string; value?: number; min?: number; max?: number; onChange: (value?: number) => void
}) {
  return <label>{label}<input type="number" min={min} max={max} value={value ?? ''} onChange={event => {
    const input = event.currentTarget

    if (!input.value) onChange(undefined)
    else if (Number.isSafeInteger(input.valueAsNumber)) onChange(Math.min(max, Math.max(min, input.valueAsNumber)))
  }} /></label>
}
