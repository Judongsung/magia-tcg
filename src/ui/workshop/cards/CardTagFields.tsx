import { CARD_TAG } from '../../../constants/cards/definition.ts'
import { useMemo } from 'react'
import { officialCards } from '../../../catalog/cards/index.ts'
import type { GameText } from '../../../locales/types.ts'
import { WorkshopChips } from '../shared/WorkshopChips.tsx'

const EXISTING_TAGS = [...new Set([...officialCards.flatMap(card => card.tags), CARD_TAG.UNIDENTIFIED])]
const NO_TAG = ''
const TAG_NAME_PLACEHOLDER = '{tag}'

interface CardTagFieldsProps {
  unit: boolean
  tags: readonly string[]
  text: GameText
  onChange: (tags: string[]) => void
}

export function CardTagFields({ unit, tags, text, onChange }: CardTagFieldsProps) {
  const labels = text.workshop
  const options = useMemo(() => EXISTING_TAGS.map(id => ({
    id,
    name: text.cardFrame.tags[id] ?? text.keywords[id]?.name ?? id,
  })).sort((a, b) => a.name.localeCompare(b.name, document.documentElement.lang)), [text])
  const available = options.filter(option => !tags.includes(option.id) && (unit || option.id !== CARD_TAG.UNIDENTIFIED))
  const chips = tags.map(tag => {
    const name = options.find(option => option.id === tag)?.name ?? tag

    return { id: tag, name, removeLabel: labels.removeTag.replace(TAG_NAME_PLACEHOLDER, () => name) }
  })

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{labels.tags}</legend>
    <select value={NO_TAG} aria-label={labels.addTag} disabled={!available.length}
      onChange={event => onChange([...tags, event.currentTarget.value])}>
      <option value={NO_TAG} disabled>{labels.addTag}</option>
      {available.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
    <WorkshopChips label={labels.tags} chips={chips} onRemove={index => onChange(tags.filter((_, i) => i !== index))} />
  </fieldset>
}
