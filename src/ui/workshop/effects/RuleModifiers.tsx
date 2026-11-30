import { CARD_TYPES } from '../../../constants/cards/definition.ts'
import { CARD_ZONE, EFFECT } from '../../../constants/cards/effects.ts'
import { FACTION_ORDER } from '../../../constants/factions.ts'
import { MAX_EFFECT_CARD_COUNT } from '../../../constants/workshop.ts'
import { cards } from '../../../data/cards/index.ts'
import type { CardEffect, CardFilter } from '../../../game/cards/definition.ts'
import type { GameText } from '../../../locales/types.ts'

const FLAG = {
  SHUFFLE: 'shuffle', RECOVER: 'allowExileRecovery', REPLACE: 'replaceIfBoardFull',
  BYPASS: 'bypassAdmission', EQUIPPED: 'onlyIfEquipped', TEMPORARY: 'temporaryExile',
  COMBINE_SEARCH_ZONES: 'combineSearchZones',
} as const
const NUMBER = {
  INCREASE: 'costIncrease',
  DISCOUNT: 'costReduction', MIN_COST: 'minimumCost', DRAW: 'drawOnSuccess',
  FALLBACK: 'fallbackDraw', NEXT_DISCOUNT: 'nextUseCostReduction', NEXT_MIN: 'nextUseMinimumCost',
} as const

interface Modifiers {
  flags?: (typeof FLAG[keyof typeof FLAG])[]
  numbers?: (typeof NUMBER[keyof typeof NUMBER])[]
  filter?: boolean
}

const create: Modifiers = { flags: [FLAG.SHUFFLE], numbers: [NUMBER.DISCOUNT, NUMBER.MIN_COST] }
const move: Modifiers = { flags: [FLAG.RECOVER, FLAG.REPLACE], numbers: [NUMBER.NEXT_DISCOUNT, NUMBER.NEXT_MIN], filter: true }
const modifiers: Record<string, Modifiers> = {
  [EFFECT.CREATE_CARD]: create,
  [EFFECT.CREATE_CARD_IF_TARGET_SURVIVES]: create,
  [EFFECT.SUMMON]: { flags: [FLAG.BYPASS] },
  [EFFECT.REPAIR]: { numbers: [NUMBER.DRAW], filter: true },
  [EFFECT.GRANT_TAG]: { flags: [FLAG.EQUIPPED], filter: true },
  [EFFECT.SEARCH_CARD]: { flags: [...(move.flags ?? []), FLAG.COMBINE_SEARCH_ZONES], numbers: [NUMBER.FALLBACK, NUMBER.DISCOUNT, NUMBER.MIN_COST], filter: true },
  [EFFECT.MOVE_CARD]: { ...move, numbers: [NUMBER.INCREASE, ...(move.numbers ?? [])] },
  [EFFECT.EXILE]: { flags: [FLAG.TEMPORARY], filter: true },
  [EFFECT.DISCOVER_CARD]: { filter: true },
  [EFFECT.TRANSFORM_ZONE_CARDS]: { filter: true },
  [EFFECT.SACRIFICE_UNIT]: { filter: true },
  [EFFECT.BUFF]: { filter: true },
}

const TAGS = [...new Set(cards.flatMap(card => card.tags))].sort()

export function RuleModifiers({ rule, text, onChange }: {
  rule: CardEffect; text: GameText; onChange: (changes: Partial<CardEffect>) => void
}) {
  const spec = modifiers[rule.type]
  const labels = text.workshopEffects

  if (!spec && rule.type !== EFFECT.APPLY_STATUS) return null

  function filter(changes: Partial<CardFilter>) {
    onChange({ filter: { ...rule.filter, ...changes } })
  }

  return <details className="card-workshop__wide"><summary>{labels.advanced}</summary>
    <div className="workshop-setting__inputs">
      {spec?.flags?.map(key => <label className="workshop-effects__optional" key={key}>
        <input type="checkbox" checked={rule[key] ?? false} onChange={event => onChange({ [key]: event.currentTarget.checked })} />
        {labels.params[key]}</label>)}
      {spec?.numbers?.map(key => <label key={key}>{labels.params[key]}<input type="number" min={0} max={MAX_EFFECT_CARD_COUNT}
        value={rule[key] ?? 0} onChange={event => onChange({ [key]: Math.min(MAX_EFFECT_CARD_COUNT, Math.max(0, Math.trunc(event.currentTarget.valueAsNumber) || 0)) })} /></label>)}
      {rule.type === EFFECT.SEARCH_CARD && rule.to !== CARD_ZONE.BOARD && <label>{labels.fields.amount}
        <input type="number" min={1} max={MAX_EFFECT_CARD_COUNT} value={rule.amount ?? 1}
          onChange={event => onChange({ amount: Math.min(MAX_EFFECT_CARD_COUNT, Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1)) })} />
      </label>}
      {rule.type === EFFECT.APPLY_STATUS && <label>{labels.params.duration}<input type="number" min={1} value={rule.duration ?? ''}
        placeholder={labels.defaultValue} onChange={event => onChange({ duration: event.currentTarget.value ? Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1) : undefined })} /></label>}
      {spec?.filter && <>
        <label>{labels.params.filterType}<select value={rule.filter?.type ?? ''} onChange={event => filter({ type: event.currentTarget.value || undefined })}>
          <option value="">{labels.any}</option>
          {Object.values(CARD_TYPES).map(type => <option key={type} value={type}>{text.cardFrame.types[type]}</option>)}
        </select></label>
        <label>{labels.params.filterTag}<select value={rule.filter?.tag ?? ''} onChange={event => filter({ tag: event.currentTarget.value || undefined })}>
          <option value="">{labels.any}</option>
          {TAGS.map(id => <option key={id} value={id}>{text.keywords[id]?.name ?? text.cardFrame.tags[id] ?? id}</option>)}
        </select></label>
        {[EFFECT.SEARCH_CARD, EFFECT.DISCOVER_CARD, EFFECT.TRANSFORM_ZONE_CARDS].some(type => type === rule.type) &&
          <label>{labels.params.filterFaction}<select value={rule.filter?.faction ?? ''} onChange={event => filter({ faction: event.currentTarget.value || undefined })}>
            <option value="">{labels.any}</option>
            {FACTION_ORDER.map(id => <option key={id} value={id}>{text.catalog.factions[id]}</option>)}
          </select></label>}
      </>}
    </div>
  </details>
}
