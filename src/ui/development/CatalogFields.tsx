import { useRef } from 'react'
import { CENTERED_ART } from '../../constants/artwork.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { OFFICIAL_CARD_FACTIONS } from '../../constants/factions.ts'
import { CARD_DRAFT_LIMITS } from '../../constants/workshop.ts'
import type { CardSource, CatalogSource, HeroSource } from '../../data/developmentCatalog.ts'
import { appendPassiveAbilities, renderRuleText, resolveAbilityText } from '../../locales/abilityTemplate.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { PowerDescription } from '../decks/HeroPowerDetails.tsx'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { CardArtworkField } from '../workshop/CardArtworkField.tsx'
import { CardBasics, HeroBasics } from '../workshop/EditorBasics.tsx'
import { ConditionFields } from '../workshop/effects/ConditionFields.tsx'
import { EquipmentFields } from './EquipmentFields.tsx'
import { STAT } from '../../constants/battle/stats.ts'
import { EFFECT_TARGET } from '../../constants/cards/effects.ts'
import { editableCatalogAura } from '../../data/workshop/catalogAbilities.ts'
import { heroEditorText } from '../../data/workshop/heroDraft.ts'
import { HeroDialogueFields } from '../workshop/HeroDialogueFields.tsx'
import { CatalogAbilityFields } from './CatalogAbilityFields.tsx'

const ADMISSION_KEYWORD = 'admission'

interface FieldsProps<T extends CatalogSource> {
  source: T
  text: GameText
  onChange: (source: CatalogSource) => void
}

function CardFields({ source, text, onChange }: FieldsProps<CardSource>) {
  const artFrame = useRef<HTMLSpanElement>(null)
  const { definition, copy } = source
  const unit = definition.type === CARD_TYPES.UNIT
  const art = definition.artUrl && { url: definition.artUrl, crop: definition.artCrop ?? CENTERED_ART }
  const update = (changes: Partial<CardSource['definition']>) => onChange({ ...source, definition: { ...definition, ...changes } })
  const template = { name: copy.name, text: copy.text }
  let preview = template

  try {
    preview = resolveAbilityText(template, definition, text, definition.id)
  } catch {
    // Show the source template while fields are being edited. Save validation reports unresolved references.
  }

  return <>
    <div className="card-workshop__preview"><CardFrame card={definition} copy={preview} text={text} artworkRef={artFrame} /></div>
    <div className="card-workshop__fields">
      <CardArtworkField artwork={art || undefined} frame={artFrame} name={copy.name} text={text}
        onChange={art => update({ artUrl: art.url, artCrop: { ...art.crop, origin: { x: art.crop.x, y: art.crop.y } } })} />
      <CardBasics text={text} factions={OFFICIAL_CARD_FACTIONS} selected={{ ...definition, name: copy.name,
        attack: definition.attack ?? CARD_DRAFT_LIMITS.MIN_ATTACK, health: definition.health ?? CARD_DRAFT_LIMITS.MIN_HEALTH,
        projectGoal: definition.project?.goal, projectStat: definition.project?.stat }}
        update={({ name, projectGoal, projectStat, ...fields }) => onChange({ ...source,
          definition: { ...definition, ...fields, ...(definition.project && { project: { ...definition.project,
            goal: projectGoal ?? definition.project.goal, stat: projectStat ?? definition.project.stat } }) },
          copy: { ...copy, name: name ?? copy.name } })}
        changeType={type => onChange({ ...source, definition: { ...definition, type,
          attack: type === CARD_TYPES.UNIT ? definition.attack ?? CARD_DRAFT_LIMITS.MIN_ATTACK : undefined,
          health: type === CARD_TYPES.UNIT ? definition.health ?? CARD_DRAFT_LIMITS.MIN_HEALTH : undefined,
          project: type === CARD_TYPES.PROJECT ? definition.project ?? { stat: STAT.SPELLS, goal: 1 } : undefined,
          equip: type === CARD_TYPES.EQUIPMENT ? definition.equip ?? { target: EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT } : undefined },
          copy: { ...copy, project: type === CARD_TYPES.PROJECT ? copy.project ?? { name: copy.name } : undefined } })} />
      <div className="card-workshop__wide">
        <ConditionFields label={text.workshopEffects.useCondition} conditions={definition.conditions} text={text}
          onChange={conditions => update({ conditions })} />
      </div>
      {unit && (definition.admissionConditions?.length || definition.tags.includes(ADMISSION_KEYWORD)) ? <div className="card-workshop__wide">
        <ConditionFields label={text.keywords[ADMISSION_KEYWORD].name} conditions={definition.admissionConditions} text={text}
          onChange={admissionConditions => update({ admissionConditions })} />
      </div> : null}
      {definition.auras?.map((aura, index) => !editableCatalogAura(aura) && <div className="card-workshop__wide" key={index}>
        <ConditionFields label={`${index + 1}. ${text.development.auraCondition}`} conditions={aura.conditions} text={text}
          onChange={conditions => update({ auras: definition.auras?.map(item => item === aura ? { ...item, conditions } : item) })} />
      </div>)}
      {definition.type === CARD_TYPES.EQUIPMENT && definition.equip && <EquipmentFields equip={definition.equip}
        preventLethalOnce={definition.preventLethalOnce} text={text} onChange={update} />}
      <CatalogAbilityFields source={source} text={text} onChange={onChange} />
      <label className="card-workshop__wide">{text.workshopEffects.effectDescription}<textarea value={copy.text}
        onChange={event => onChange({ ...source, copy: { ...copy, text: event.currentTarget.value } })} /></label>
    </div>
  </>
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
