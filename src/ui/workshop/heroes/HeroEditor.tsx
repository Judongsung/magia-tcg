import { useRef, type ReactNode, type Ref } from 'react'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { ABILITY_KIND } from '../../../constants/workshop.ts'
import { hasActivePower, type HeroDraft, type heroPowerPreview } from '../../../data/workshop/heroDraft.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { DeckHeroArt } from '../../decks/portrait/DeckHeroArt.tsx'
import { PowerDescription } from '../../decks/portrait/HeroPowerDetails.tsx'
import { CardArtworkField } from '../shared/CardArtworkField.tsx'
import { HeroBasics } from '../shared/EditorBasics.tsx'
import { HeroDialogueFields } from './HeroDialogueFields.tsx'
import { AbilityFields } from '../effects/EffectFields.tsx'
import { ConditionFields } from '../effects/ConditionFields.tsx'

interface HeroEditorProps {
  draft: HeroDraft
  text: GameText
  copy: AbilityText
  preview?: ReturnType<typeof heroPowerPreview>
  update: (changes: Partial<HeroDraft>) => void
  previewRef?: Ref<HTMLDivElement>
  previewAction?: ReactNode
  idField?: ReactNode
  children?: ReactNode
}

export function HeroEditor({ draft, text, copy, update, preview, previewRef, previewAction, idField, children }: HeroEditorProps) {
  const frame = useRef<HTMLSpanElement>(null)
  const labels = text.workshop
  const heading = draft.name.trim() || labels.newHero
  const active = hasActivePower(draft)
  const manual = draft.description !== undefined
  const passive = draft.passiveDescription !== undefined || draft.abilities.some(row => row.kind === ABILITY_KIND.CONTINUOUS)

  return <>
    <div className="card-workshop__preview">
      <div ref={previewRef} className="hero-workshop__sheet">
        <span className="hero-workshop__portrait" ref={frame}><DeckHeroArt deck={{ heroId: draft.id,
          heroPresentation: { portraitUrl: draft.artwork?.url, portraitCrop: draft.artwork?.crop } }} /></span>
        <strong>{heading}</strong>
        <PowerDescription power={copy} text={text} cost={active ? draft.cost : undefined} />
      </div>
      {previewAction}
    </div>
    <div className="card-workshop__fields">
      <CardArtworkField artwork={draft.artwork} frame={frame} name={heading} text={text} onChange={artwork => update({ artwork })} />
      <HeroBasics draft={draft} active={active} text={text} update={update} idField={idField} />
      {active && <div className="card-workshop__wide">
        <ConditionFields label={labels.heroCondition} conditions={draft.conditions} previews={manual ? undefined : preview?.conditions}
          text={text} onChange={conditions => update({ conditions })} />
      </div>}
      <AbilityFields heroPower rows={draft.abilities} previews={manual ? undefined : preview?.rows} cardType={CARD_TYPES.UNIT} text={text}
        onChange={abilities => update({ abilities, conditions: hasActivePower({ abilities }) ? draft.conditions : [],
          passiveDescription: abilities.some(row => row.kind === ABILITY_KIND.CONTINUOUS) || !preview ? draft.passiveDescription : undefined })} />
      {preview && <label className="workshop-effects__optional">
        <input type="checkbox" checked={manual} onChange={event => update({
          description: event.currentTarget.checked ? preview.source.text : undefined,
          passiveDescription: event.currentTarget.checked ? preview.source.passiveText : undefined,
        })} />
        {text.workshopEffects.manualDescription}
      </label>}
      {manual && <label className="card-workshop__wide">{text.workshopEffects.effectDescription}
        <textarea value={draft.description} onChange={event => update({ description: event.currentTarget.value })} />
      </label>}
      {manual && passive && <label className="card-workshop__wide">{text.workshopEffects.kinds.continuous}
        <textarea value={draft.passiveDescription ?? ''} onChange={event => update({ passiveDescription: event.currentTarget.value })} />
      </label>}
      <HeroDialogueFields dialogues={draft.dialogues} text={text} onChange={dialogues => update({ dialogues })} />
      {children}
    </div>
  </>
}
