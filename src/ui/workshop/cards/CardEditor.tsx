import { CardRuleFields } from './CardRuleFields.tsx'
import { useRef, type ReactNode, type Ref } from 'react'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { EFFECT_TARGET } from '../../../constants/cards/effects.ts'
import { changeCardType, type CardDraft } from '../../../data/workshop/cardDraft.ts'
import type { draftPreview } from '../../../data/workshop/effects/effectCopy.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'
import type { AbilityText, GameText } from '../../../locales/types.ts'
import { CardFrame } from '../../shared/cards/CardFrame.tsx'
import { CardArtworkField } from '../shared/CardArtworkField.tsx'
import { CardBasics } from '../shared/EditorBasics.tsx'
import { EquipmentFields } from './EquipmentFields.tsx'
import { ConditionFields } from '../effects/ConditionFields.tsx'
import { AbilityFields } from '../effects/EffectFields.tsx'

const ADMISSION_KEYWORD = 'admission'

interface CardEditorProps {
  draft: CardDraft
  definition: CardDefinition
  copy: AbilityText
  preview?: ReturnType<typeof draftPreview>
  text: GameText
  factions: readonly string[]
  update: (changes: Partial<CardDraft>) => void
  previewRef?: Ref<HTMLDivElement>
  previewAction?: ReactNode
  idField?: ReactNode
  children?: ReactNode
}

export function CardEditor({ draft, definition, copy, text, factions, update, preview, previewRef, previewAction, idField, children }: CardEditorProps) {
  const frame = useRef<HTMLSpanElement>(null)
  const labels = text.workshopEffects
  const manual = draft.description !== undefined
  const admission = draft.type === CARD_TYPES.UNIT && (draft.admissionConditions?.length || draft.tags.includes(ADMISSION_KEYWORD))

  return <>
    <div className="card-workshop__preview" ref={previewRef}>
      <CardFrame card={definition} text={text} copy={copy} artworkRef={frame} />
      {previewAction}
    </div>
    <div className="card-workshop__fields">
      <CardArtworkField artwork={draft.artwork} frame={frame} name={copy.name} text={text} onChange={artwork => update({ artwork })} />
      <CardBasics selected={draft} text={text} factions={factions} update={update} idField={idField}
        changeType={type => update(changeCardType(draft, type))} />
      <CardRuleFields draft={draft} text={text} update={update} />
      <div className="card-workshop__wide">
        <ConditionFields label={labels.useCondition} conditions={draft.conditions} previews={manual ? undefined : preview?.conditions}
          text={text} onChange={conditions => update({ conditions })} />
      </div>
      {admission && <div className="card-workshop__wide">
        <ConditionFields label={text.keywords[ADMISSION_KEYWORD].name} conditions={draft.admissionConditions}
          text={text} onChange={admissionConditions => update({ admissionConditions })} />
      </div>}
      {draft.type === CARD_TYPES.EQUIPMENT && <EquipmentFields equip={draft.equip ?? { target: EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT }}
        preventLethalOnce={draft.preventLethalOnce} text={text} onChange={update} />}
      <AbilityFields rows={draft.abilities} previews={manual ? undefined : preview?.rows} cardType={draft.type}
        text={text} onChange={abilities => update({ abilities })} />
      {preview && <label className="workshop-effects__optional">
        <input type="checkbox" checked={manual}
          onChange={event => update({ description: event.currentTarget.checked ? preview.source.text : undefined })} />
        {labels.manualDescription}
      </label>}
      {manual && <label className="card-workshop__wide">{labels.effectDescription}
        <textarea value={draft.description} onChange={event => update({ description: event.currentTarget.value })} />
      </label>}
      {children}
    </div>
  </>
}
