import { useRef, useState } from 'react'
import { CENTERED_ART } from '../../constants/artwork.ts'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { OFFICIAL_CARD_FACTIONS } from '../../constants/factions.ts'
import type { CardSource, CatalogSource, HeroSource } from '../../data/developmentCatalog.ts'
import { appendPassiveAbilities, renderRuleText, resolveAbilityText } from '../../locales/abilityTemplate.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { PowerDescription } from '../decks/HeroPowerDetails.tsx'
import { CardArtworkField } from '../workshop/CardArtworkField.tsx'
import { HeroBasics } from '../workshop/EditorBasics.tsx'
import { ConditionFields } from '../workshop/effects/ConditionFields.tsx'
import { editableCatalogAura, catalogCardDraft, applyCardDraft } from '../../data/workshop/catalogAbilities.ts'
import { heroEditorText } from '../../data/workshop/heroDraft.ts'
import { HeroDialogueFields } from '../workshop/HeroDialogueFields.tsx'
import { CatalogAbilityFields } from './CatalogAbilityFields.tsx'
import { CardEditor } from '../workshop/CardEditor.tsx'
import { OPTION_NUMBER_PLACEHOLDER } from '../../constants/workshop.ts'
import { descriptionPreview } from '../../data/workshop/effects/effectCopy.ts'

interface FieldsProps<T extends CatalogSource> {
  source: T
  text: GameText
  onChange: (source: CatalogSource) => void
}

function CardFields({ source, text, onChange }: FieldsProps<CardSource>) {
  const signature = JSON.stringify(source)
  const [editor, setEditor] = useState(() => ({ signature, draft: catalogCardDraft(source), original: source }))

  if (signature !== editor.signature) setEditor({ signature, draft: catalogCardDraft(source), original: source })

  const { definition, copy } = source
  const preview = descriptionPreview(copy, definition, text, definition.id)
  const label = (index: number) => text.workshopEffects.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1))

  return <CardEditor draft={editor.draft} definition={definition} copy={preview.copy} text={text} factions={OFFICIAL_CARD_FACTIONS}
    update={changes => {
      const draft = { ...editor.draft, ...changes }
      const next = applyCardDraft(editor.original, draft, label)

      setEditor({ ...editor, signature: JSON.stringify(next), draft })
      onChange(next)
    }}>
    {definition.auras?.map((aura, index) => !editableCatalogAura(aura) && <div className="card-workshop__wide" key={index}>
      <ConditionFields label={`${index + 1}. ${text.workshopEffects.auraCondition}`} conditions={aura.conditions} text={text}
        onChange={conditions => onChange({ ...source, definition: { ...definition,
          auras: definition.auras?.map(item => item === aura ? { ...item, conditions } : item) } })} />
    </div>)}
    {!preview.valid && <p role="alert">{text.workshopEffects.invalid} {preview.error}</p>}
  </CardEditor>
}

function HeroFields({ source, text, onChange }: FieldsProps<HeroSource>) {
  const artFrame = useRef<HTMLSpanElement>(null)
  const { definition, copy } = source
  const labels = text.workshop
  const art = definition.portraitUrl && { url: definition.portraitUrl, crop: definition.portraitCrop ?? CENTERED_ART }
  const update = (changes: Partial<HeroSource['definition']>) => onChange({ ...source, definition: { ...definition, ...changes } })
  const template = { name: copy.power.name, text: copy.power.text }
  let power = template

  try {
    const active = resolveAbilityText(template, definition.power, text, definition.id)
    const passive = copy.power.passiveText && renderRuleText(copy.power.passiveText, definition.power, text, definition.id)

    power = passive ? appendPassiveAbilities(active, [passive.textParts ?? [passive.text]], text.keywords) : active
  } catch {
    // Keep the original template visible until the source is valid.
  }

  return <>
    <div className="card-workshop__preview">
      <div className="hero-workshop__sheet">
        <span className="hero-workshop__portrait" ref={artFrame}><DeckHeroArt deck={{ heroId: definition.id,
          heroPresentation: { portraitUrl: definition.portraitUrl, portraitCrop: definition.portraitCrop } }} /></span>
        <strong>{copy.name}</strong>
        <PowerDescription power={power} text={text} cost={definition.power.effects.length ? definition.power.cost : undefined} />
      </div>
    </div>
    <div className="card-workshop__fields">
      <CardArtworkField artwork={art || undefined} frame={artFrame} name={copy.name} text={text}
        onChange={art => update({ portraitUrl: art.url, portraitCrop: art.crop })} />
      <HeroBasics draft={{ name: copy.name, powerName: copy.power.name, cost: definition.power.cost, faction: definition.faction }}
        active={Boolean(definition.power.effects.length)} text={text} update={({ name, powerName, faction, cost }) => onChange({ ...source,
          definition: { ...definition, faction: faction ?? definition.faction, power: { ...definition.power, cost: cost ?? definition.power.cost } },
          copy: { ...copy, name: name ?? copy.name, power: { ...copy.power, name: powerName ?? copy.power.name } } })} />
      {Boolean(definition.power.effects.length) && <ConditionFields label={labels.heroCondition} conditions={definition.power.conditions}
        text={text} onChange={conditions => update({ power: { ...definition.power, conditions } })} />}
      <label>{text.workshopEffects.effectDescription}<textarea value={copy.power.text}
        onChange={event => onChange({ ...source, copy: { ...copy, power: { ...copy.power, text: event.currentTarget.value } } })} /></label>
      {(definition.power.passive || copy.power.passiveText) && <label>{text.workshopEffects.kinds.continuous}<textarea value={copy.power.passiveText ?? ''}
        onChange={event => onChange({ ...source, copy: { ...copy, power: { ...copy.power, passiveText: event.currentTarget.value } } })} /></label>}
      <label className="workshop-effects__optional">
        <input type="checkbox" checked={definition.opponentOnly === true} onChange={event => update({ opponentOnly: event.currentTarget.checked })} />
        {text.development.opponentOnly}
      </label>
      <HeroDialogueFields dialogues={copy.dialogues} text={text} onChange={dialogues => onChange({ ...source, copy: { ...copy, dialogues } })} />
      <CatalogAbilityFields source={source} text={heroEditorText(text)} onChange={onChange} />
    </div>
  </>
}

export function CatalogFields({ source, text, onChange }: FieldsProps<CatalogSource>) {
  return source.type === DEVELOPMENT_UPDATE.CARD
    ? <CardFields source={source} text={text} onChange={onChange} />
    : <HeroFields source={source} text={text} onChange={onChange} />
}
