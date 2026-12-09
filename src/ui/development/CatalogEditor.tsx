import { useState } from 'react'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { OFFICIAL_CARD_FACTIONS } from '../../constants/factions.ts'
import { OPTION_NUMBER_PLACEHOLDER } from '../../constants/workshop.ts'
import type { CardSource, CatalogSource, HeroSource } from '../../data/developmentCatalog.ts'
import { applyCardDraft, applyHeroDraft, catalogCardDraft, catalogHeroDraft, editableCatalogAura } from '../../data/workshop/catalogAbilities.ts'
import { heroEditorText } from '../../data/workshop/heroDraft.ts'
import type { AbilityText, GameText } from '../../locales/types.ts'
import { CardEditor } from '../workshop/CardEditor.tsx'
import { HeroEditor } from '../workshop/HeroEditor.tsx'
import { ConditionFields } from '../workshop/effects/ConditionFields.tsx'

interface EditorProps<T extends CatalogSource> {
  source: T
  copy: AbilityText
  text: GameText
  onChange: (source: CatalogSource) => void
}

// Keep row IDs stable for field edits. Raw JSON changes replace the entire draft.
function useCatalogDraft<S extends CatalogSource, D extends object>(
  { source, text, onChange }: EditorProps<S>, read: (source: S) => D,
  write: (original: S, draft: D, optionLabel: (index: number) => string) => S,
) {
  const signature = JSON.stringify(source)
  const [editor, setEditor] = useState(() => ({ signature, draft: read(source), original: source }))

  if (signature !== editor.signature) setEditor({ signature, draft: read(source), original: source })

  function update(changes: Partial<D>) {
    const draft = { ...editor.draft, ...changes }
    const next = write(editor.original, draft, index => text.workshopEffects.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1)))

    setEditor({ ...editor, signature: JSON.stringify(next), draft })
    onChange(next)
  }

  return { draft: editor.draft, update }
}

function CatalogCard(props: EditorProps<CardSource>) {
  const { source, text, copy, onChange } = props
  const { definition } = source
  const editor = useCatalogDraft(props, catalogCardDraft, applyCardDraft)

  return <CardEditor {...editor} definition={definition} copy={copy} text={text} factions={OFFICIAL_CARD_FACTIONS}>
    {definition.auras?.map((aura, index) => !editableCatalogAura(aura) && <div className="card-workshop__wide" key={index}>
      <ConditionFields label={`${index + 1}. ${text.workshopEffects.auraCondition}`} conditions={aura.conditions} text={text}
        onChange={conditions => onChange({ ...source, definition: { ...definition,
          auras: definition.auras?.map(item => item === aura ? { ...item, conditions } : item) } })} />
    </div>)}
  </CardEditor>
}

function CatalogHero(props: EditorProps<HeroSource>) {
  const { source, text, copy, onChange } = props
  const { definition } = source
  const editor = useCatalogDraft(props, catalogHeroDraft, applyHeroDraft)

  return <HeroEditor {...editor} copy={copy} text={heroEditorText(text)}>
    <label className="workshop-effects__optional">
      <input type="checkbox" checked={definition.opponentOnly === true}
        onChange={event => onChange({ ...source, definition: { ...definition, opponentOnly: event.currentTarget.checked } })} />
      {text.development.opponentOnly}
    </label>
  </HeroEditor>
}

export function CatalogEditor({ source, copy, text, onChange }: EditorProps<CatalogSource>) {
  return source.type === DEVELOPMENT_UPDATE.CARD
    ? <CatalogCard source={source} copy={copy} text={text} onChange={onChange} />
    : <CatalogHero source={source} copy={copy} text={text} onChange={onChange} />
}
