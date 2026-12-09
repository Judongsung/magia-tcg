import { useState } from 'react'
import { DEVELOPMENT_UPDATE } from '../../../constants/development.ts'
import { OFFICIAL_CARD_FACTIONS } from '../../../constants/factions.ts'
import { OPTION_NUMBER_PLACEHOLDER } from '../../../constants/workshop.ts'
import type { CardSource, CatalogSource, HeroSource } from '../../../data/developmentCatalog.ts'
import { applyCardDraft, applyHeroDraft, catalogCardDraft, catalogHeroDraft, editableCatalogAura } from '../../../data/workshop/catalogAbilities.ts'
import { abilityPreview } from '../../../data/workshop/effects/effectCopy.ts'
import { heroEditorText } from '../../../data/workshop/heroDraft.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { CardEditor } from '../../workshop/cards/CardEditor.tsx'
import { HeroEditor } from '../../workshop/heroes/HeroEditor.tsx'
import { ConditionFields } from '../../workshop/effects/ConditionFields.tsx'

interface EditorProps<T extends CatalogSource> {
  source: T
  copy: AbilityText
  text: GameText
  onChange: (source: CatalogSource, valid?: boolean) => void
}

// Keep row IDs stable for field edits. Raw JSON changes replace the entire draft.
function useCatalogDraft<S extends CatalogSource, D extends { description?: string }>(
  { source, text, onChange }: EditorProps<S>, read: (source: S) => D,
  write: (original: S, draft: D, optionLabel: (index: number) => string) => S,
  generate: (draft: D, source: S) => ReturnType<typeof abilityPreview>,
) {
  const signature = JSON.stringify(source)
  const [editor, setEditor] = useState(() => ({ signature, draft: read(source), original: source }))

  if (signature !== editor.signature) setEditor({ signature, draft: read(source), original: source })

  function update(changes: Partial<D>) {
    const draft = { ...editor.draft, ...changes }
    const next = write(editor.original, draft, index => text.workshopEffects.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1)))

    const generated = draft.description === undefined ? generate(draft, next) : undefined

    if (generated) {
      if (next.type === DEVELOPMENT_UPDATE.CARD) next.copy.text = generated.source.text
      else {
        next.copy.power.text = generated.source.text
        next.copy.power.passiveText = generated.source.passiveText
      }
    }

    setEditor({ ...editor, signature: JSON.stringify(next), draft })
    onChange(next, generated?.valid)
  }

  return { draft: editor.draft, update, generated: generate(editor.draft, source) }
}

function CatalogCard(props: EditorProps<CardSource>) {
  const { source, text, copy, onChange } = props
  const { definition } = source
  const { generated, ...editor } = useCatalogDraft(props, catalogCardDraft, applyCardDraft,
    (draft, next) => abilityPreview(draft, next.definition, text))
  const available = editor.draft.description === undefined || (generated.valid && (generated.source.text || !source.copy.text))

  return <CardEditor {...editor} preview={available ? generated : undefined} definition={definition} copy={copy} text={text} factions={OFFICIAL_CARD_FACTIONS}>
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
  const localized = heroEditorText(text)
  const { generated, ...editor } = useCatalogDraft(props, catalogHeroDraft, applyHeroDraft,
    (draft, next) => abilityPreview(draft, next.definition.power, localized))
  const available = editor.draft.description === undefined || (generated.valid && (!definition.power.passive || generated.source.passiveText))

  return <HeroEditor {...editor} preview={available ? generated : undefined} copy={copy} text={localized}>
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
