import { useMemo } from 'react'
import { cards } from '../../data/cards/index.ts'
import type { GameText } from '../../locales/types.ts'

const EXISTING_TAGS = [...new Set(cards.flatMap(card => card.tags))]
const NO_TAG = ''
const TAG_NAME_PLACEHOLDER = '{tag}'

interface CardTagFieldsProps {
  tags: readonly string[]
  text: GameText
  onChange: (tags: string[]) => void
}

export function CardTagFields({ tags, text, onChange }: CardTagFieldsProps) {
  const labels = text.workshop
  const options = useMemo(() => EXISTING_TAGS.map(id => ({
    id,
    name: text.cardFrame.tags[id] ?? text.keywords[id]?.name ?? id,
  })).sort((a, b) => a.name.localeCompare(b.name, document.documentElement.lang)), [text])
  const available = options.filter(option => !tags.includes(option.id))

  return <fieldset className="card-workshop__wide card-workshop__tags">
    <legend>{labels.tags}</legend>
    <select value={NO_TAG} aria-label={labels.addTag} disabled={!available.length}
      onChange={event => onChange([...tags, event.currentTarget.value])}>
      <option value={NO_TAG} disabled>{labels.addTag}</option>
      {available.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
    {tags.length > 0 && <ul className="card-workshop__selected-tags" aria-label={labels.tags}>
      {tags.map(tag => {
        const name = options.find(option => option.id === tag)?.name ?? tag

        return <li className="card-workshop__tag" key={tag}>
          <span>{name}</span>
          <button type="button" aria-label={labels.removeTag.replace(TAG_NAME_PLACEHOLDER, name)}
            onClick={() => onChange(tags.filter(entry => entry !== tag))} />
        </li>
      })}
    </ul>}
  </fieldset>
}
