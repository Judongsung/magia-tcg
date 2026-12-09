import type { ReactNode } from 'react'
import { BATTLE_RULES } from '../../../constants/battle/rules.ts'
import { STAT } from '../../../constants/battle/stats.ts'
import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { FACTION_ORDER } from '../../../constants/factions.ts'
import { CARD_DRAFT_LIMITS } from '../../../constants/workshop.ts'
import { DRAFT_CARD_TYPES, type CardDraft } from '../../../data/workshop/cardDraft.ts'
import { WORKSHOP_STATS } from '../../../data/workshop/effects/effectSpecs.ts'
import { statLabel } from '../../../locales/battleText.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardTagFields } from '../cards/CardTagFields.tsx'

type CardValues = Pick<CardDraft, 'name' | 'collectible' | 'cost' | 'faction' | 'type' | 'tags' | 'attack' | 'health' | 'projectGoal' | 'projectStat' | 'designatedSlot'>
type HeroValues = { name: string; faction: string; powerName: string; cost: number }

export function CardBasics({ selected, text, factions, update, changeType, idField }: {
  selected: CardValues; text: GameText; factions: readonly string[]; update: (changes: Partial<CardValues>) => void
  changeType: (type: CardValues['type']) => void; idField?: ReactNode
}) {
  const labels = text.workshop

  return <>
    <label className="workshop-effects__optional card-workshop__generated-only">
      <input type="checkbox" checked={selected.collectible === false}
        onChange={event => update({ collectible: event.currentTarget.checked ? false : undefined })} />
      {labels.generatedOnlyCard}
    </label>
    <label>{labels.cardName}
      <input value={selected.name} onChange={event => update({ name: event.currentTarget.value })} />
    </label>
    {idField}
    <label>{labels.mana}
      <input type="number" min={CARD_DRAFT_LIMITS.MIN_COST} value={selected.cost}
        onChange={event => update({ cost: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_COST) })} />
    </label>
    <label>{text.catalog.faction}
      <select value={selected.faction} onChange={event => update({ faction: event.currentTarget.value })}>
        {factions.map(faction => <option value={faction} key={faction}>{text.catalog.factions[faction]}</option>)}
      </select>
    </label>
    <label>{labels.cardType}
      <select value={selected.type} onChange={event => {
        const type = DRAFT_CARD_TYPES.find(value => value === event.currentTarget.value)

        if (type) changeType(type)
      }}>
        {DRAFT_CARD_TYPES.map(type => <option value={type} key={type}>{text.cardFrame.types[type]}</option>)}
      </select>
    </label>
    <CardTagFields unit={selected.type === CARD_TYPES.UNIT} tags={selected.tags} text={text} onChange={tags => update({ tags })} />
    {selected.type === CARD_TYPES.PROJECT && <label>{text.workshopEffects.stat}
      <select value={selected.projectStat ?? STAT.SPELLS} onChange={event => update({ projectStat: event.currentTarget.value })}>
        {WORKSHOP_STATS.map(stat => <option key={stat} value={stat}>{statLabel(text, stat)}</option>)}
      </select>
    </label>}
    {selected.type === CARD_TYPES.PROJECT && <label>{text.workshopEffects.projectGoal}
      <input type="number" min={1} value={selected.projectGoal ?? 1}
        onChange={event => update({ projectGoal: readCardNumber(event.currentTarget, 1) })} />
    </label>}
    {selected.type === CARD_TYPES.UNIT && <>
      <label>{text.workshopEffects.params.designatedSlot}
        <select value={selected.designatedSlot ?? ''} onChange={event => update({ designatedSlot: Number(event.currentTarget.value) || undefined })}>
          <option value="">{text.workshopEffects.any}</option>
          {Array.from({ length: BATTLE_RULES.BOARD_SLOTS }, (_, i) => <option key={i}>{i + 1}</option>)}
        </select>
      </label>
      <label>{text.cardFrame.attack}
        <input type="number" min={CARD_DRAFT_LIMITS.MIN_ATTACK} value={selected.attack}
          onChange={event => update({ attack: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_ATTACK) })} />
      </label>
      <label>{text.cardFrame.health}
        <input type="number" min={CARD_DRAFT_LIMITS.MIN_HEALTH} value={selected.health}
          onChange={event => update({ health: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_HEALTH) })} />
      </label>
    </>}
  </>
}

export function HeroBasics({ draft, active, text, update, idField }: {
  draft: HeroValues; active: boolean; text: GameText; update: (changes: Partial<HeroValues>) => void; idField?: ReactNode
}) {
  const labels = text.workshop

  return <>
    <label>{labels.heroName}<input value={draft.name} onChange={event => update({ name: event.target.value })} /></label>
    {idField}
    <label>{text.catalog.faction}<select value={draft.faction} onChange={event => update({ faction: event.target.value })}>
      {FACTION_ORDER.map(id => <option key={id} value={id}>{text.catalog.factions[id]}</option>)}</select></label>
    <label>{labels.powerName}<input value={draft.powerName} onChange={event => update({ powerName: event.target.value })} /></label>
    <label>{labels.mana}<input type="number" min={CARD_DRAFT_LIMITS.MIN_COST} disabled={!active} value={draft.cost}
      onChange={event => update({ cost: readCardNumber(event.currentTarget, CARD_DRAFT_LIMITS.MIN_COST) })} /></label>
  </>
}

function readCardNumber(input: HTMLInputElement, minimum: number) {
  const value = input.valueAsNumber

  return Number.isFinite(value) ? Math.max(minimum, Math.trunc(value)) : minimum
}
