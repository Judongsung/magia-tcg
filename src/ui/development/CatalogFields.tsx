import { useRef } from 'react'
import { CENTERED_ART } from '../../constants/artwork.ts'
import { TRIGGER } from '../../constants/cards/effects.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { FACTION_ORDER } from '../../constants/factions.ts'
import { CARD_DRAFT_LIMITS } from '../../constants/workshop.ts'
import type { CardSource, CatalogSource, HeroSource } from '../../data/developmentCatalog.ts'
import { DRAFT_CARD_FACTIONS } from '../../data/workshop/cardDraft.ts'
import { EFFECT_SPECS, RULE_PARAM } from '../../data/workshop/effects/effectRules.ts'
import type { CardEffect } from '../../game/cards/definition.ts'
import { appendPassiveAbilities, renderRuleText, resolveAbilityText } from '../../locales/abilityTemplate.ts'
import type { GameText } from '../../locales/types.ts'
import { DeckHeroArt } from '../decks/DeckHeroArt.tsx'
import { PowerDescription } from '../decks/HeroPowerDetails.tsx'
import { CardFrame } from '../shared/cards/CardFrame.tsx'
import { CardArtworkField } from '../workshop/CardArtworkField.tsx'
import { CardTagFields } from '../workshop/CardTagFields.tsx'
import { HeroDialogueFields } from '../workshop/HeroDialogueFields.tsx'
import { RuleParameters } from '../workshop/effects/RuleParameters.tsx'

interface FieldsProps<T extends CatalogSource> {
  source: T
  text: GameText
  onChange: (source: T) => void
}

function NumField({ label, value, min, onChange }: { label: string; value: number; min: number; onChange: (value: number) => void }) {
  return <label>{label}<input type="number" min={min} value={value} onChange={event => {
    const number = event.currentTarget.valueAsNumber

    if (Number.isSafeInteger(number) && number >= min) onChange(number)
  }} /></label>
}

function FactionField({ value, factions, text, onChange }: { value: string; factions: readonly string[]; text: GameText; onChange: (faction: string) => void }) {
  return <label>{text.catalog.faction}<select value={value} onChange={event => onChange(event.currentTarget.value)}>
    {factions.map(faction => <option key={faction} value={faction}>{text.catalog.factions[faction]}</option>)}
  </select></label>
}

function EditableEffects({ effects, cardType, text, onChange }: {
  effects: CardEffect[]; cardType: CardSource['definition']['type']; text: GameText; onChange: (effects: CardEffect[]) => void
}) {
  const rows = effects.map((rule, index) => ({ rule, index })).filter(({ rule }) => {
    if (!rule || !Object.hasOwn(EFFECT_SPECS, rule.type) || rule.options || rule.branches) return false

    const params = EFFECT_SPECS[rule.type].params ?? []

    return !params.includes(RULE_PARAM.OPTIONS) && !params.includes(RULE_PARAM.BRANCHES)
  })

  if (!rows.length) return null

  return <fieldset className="card-workshop__wide workshop-conditions">
    <legend>{text.workshopEffects.effect}</legend>
    {rows.map(({ rule, index }) => <details className="workshop-setting" key={index}>
      <summary>{index + 1}. {text.workshopEffects.names[rule.type]}</summary>
      <div className="workshop-setting__inputs">
        <RuleParameters cardType={cardType} trigger={rule.trigger ?? TRIGGER.PLAY} rule={rule} text={text}
          onChange={changes => onChange(effects.map((item, position) => position === index ? { ...item, ...changes } : item))} />
      </div>
    </details>)}
  </fieldset>
}

function CardFields({ source, text, onChange }: FieldsProps<CardSource>) {
  const artFrame = useRef<HTMLSpanElement>(null)
  const { definition, copy } = source
  const labels = text.workshop
  const unit = definition.type === CARD_TYPES.UNIT
  const art = definition.artUrl && { url: definition.artUrl, crop: definition.artCrop ?? CENTERED_ART }
  const update = (changes: Partial<CardSource['definition']>) => onChange({ ...source, definition: { ...definition, ...changes } })
  const template = { name: copy.name, text: copy.text }
  let preview = template

  try {
    preview = resolveAbilityText(template, definition, text.keywords, definition.id)
  } catch {
    // Show the source template while fields are being edited. Save validation reports unresolved references.
  }

  return <>
    <div className="card-workshop__preview"><CardFrame card={definition} copy={preview} text={text} artworkRef={artFrame} /></div>
    <div className="card-workshop__fields">
      <CardArtworkField artwork={art || undefined} frame={artFrame} name={copy.name} text={text}
        onChange={art => update({ artUrl: art.url, artCrop: { ...art.crop, origin: { x: art.crop.x, y: art.crop.y } } })} />
      <label>{labels.cardName}<input value={copy.name} onChange={event => onChange({ ...source, copy: { ...copy, name: event.currentTarget.value } })} /></label>
      <FactionField value={definition.faction} factions={DRAFT_CARD_FACTIONS} text={text} onChange={faction => update({ faction })} />
      <NumField label={labels.mana} value={definition.cost} min={CARD_DRAFT_LIMITS.MIN_COST} onChange={cost => update({ cost })} />
      {unit && <>
        <NumField label={text.cardFrame.attack} value={definition.attack!} min={CARD_DRAFT_LIMITS.MIN_ATTACK} onChange={attack => update({ attack })} />
        <NumField label={text.cardFrame.health} value={definition.health!} min={CARD_DRAFT_LIMITS.MIN_HEALTH} onChange={health => update({ health })} />
      </>}
      <label className="workshop-effects__optional">
        <input type="checkbox" checked={definition.collectible === false} onChange={event => update({ collectible: event.currentTarget.checked ? false : undefined })} />
        {labels.generatedOnlyCard}
      </label>
      <CardTagFields unit={unit} tags={definition.tags} text={text} onChange={tags => update({ tags })} />
      {Array.isArray(definition.effects) && <EditableEffects effects={definition.effects} cardType={definition.type}
        text={text} onChange={effects => update({ effects })} />}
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
    const active = resolveAbilityText(template, definition.power, text.keywords, definition.id)
    const passive = copy.power.passiveText && renderRuleText(copy.power.passiveText, definition.power, text.keywords, definition.id)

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
      <label>{labels.heroName}<input value={copy.name} onChange={event => onChange({ ...source, copy: { ...copy, name: event.currentTarget.value } })} /></label>
      <FactionField value={definition.faction} factions={FACTION_ORDER} text={text} onChange={faction => update({ faction })} />
      <label>{labels.powerName}<input value={copy.power.name}
        onChange={event => onChange({ ...source, copy: { ...copy, power: { ...copy.power, name: event.currentTarget.value } } })} /></label>
      <NumField label={labels.mana} value={definition.power.cost} min={CARD_DRAFT_LIMITS.MIN_COST}
        onChange={cost => update({ power: { ...definition.power, cost } })} />
      <label className="workshop-effects__optional">
        <input type="checkbox" checked={definition.opponentOnly === true} onChange={event => update({ opponentOnly: event.currentTarget.checked })} />
        {text.development.opponentOnly}
      </label>
      <HeroDialogueFields dialogues={copy.dialogues} text={text} onChange={dialogues => onChange({ ...source, copy: { ...copy, dialogues } })} />
      <EditableEffects effects={definition.power.effects} cardType={CARD_TYPES.UNIT} text={text}
        onChange={effects => update({ power: { ...definition.power, effects } })} />
      {Array.isArray(definition.power.passive?.effects) && <EditableEffects effects={definition.power.passive.effects}
        cardType={CARD_TYPES.UNIT} text={text} onChange={effects => update({ power: {
          ...definition.power, passive: { ...definition.power.passive, effects },
        } })} />}
    </div>
  </>
}

export function CatalogFields({ source, text, onChange }: FieldsProps<CatalogSource>) {
  return source.type === DEVELOPMENT_UPDATE.CARD
    ? <CardFields source={source} text={text} onChange={onChange} />
    : <HeroFields source={source} text={text} onChange={onChange} />
}
