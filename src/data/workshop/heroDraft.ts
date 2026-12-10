import { createDraftLibrary } from './draftLibrary.ts'
import { migrateWorkshopEffects } from './effects/migrateWorkshopEffects.ts'
import { BATTLE_RULES } from '../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { CARD_ZONE, CREATED_CARD_SOURCE, EFFECT_TARGET, TRIGGER } from '../../constants/cards/effects.ts'
import { FACTION, FACTION_ORDER } from '../../constants/factions.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import { ABILITY_KIND, CONTINUOUS_EFFECT } from '../../constants/workshop.ts'
import type { CardEffect } from '../../game/cards/definition.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { officialHeroes, setWorkshopHeroes } from '../heroes/index.ts'
import { validAbilities, hasEffectRule, type DraftAbility } from './effects/abilities.ts'
import { battleConditions, battleEffect, draftCostModifiers, draftValueModifiers, type CardDraftArtwork } from './cardDraft.ts'
import { abilityPreview, descriptionPreview } from './effects/effectCopy.ts'
import { HERO_EFFECT_SPECS } from './effects/effectSpecs.ts'
import { validConditions } from './effects/effectValidation.ts'
import type { DraftCondition } from './effects/effectDraft.ts'
import { isArtwork } from './savedCards.ts'

const STORAGE_KEY = `${GAME_STORAGE_PREFIX}workshop.heroes`
const DEFAULT_POWER_COST = 2

export interface HeroDraft {
  id: string
  name: string
  faction: string
  artwork?: CardDraftArtwork
  powerName: string
  description?: string
  passiveDescription?: string
  cost: number
  conditions: DraftCondition[]
  abilities: DraftAbility[]
  dialogues: string[]
  includedInGame?: boolean
}

export function createHeroDraft(): HeroDraft {
  return { id: crypto.randomUUID(), name: '', faction: FACTION.NEUTRAL, powerName: '', cost: DEFAULT_POWER_COST,
    conditions: [], abilities: [], dialogues: [] }
}

function validHeroRule(rule: CardEffect): boolean {
  if (rule.activeZone === CARD_ZONE.HAND || rule.cardSource === CREATED_CARD_SOURCE.SELF
    || !Object.hasOwn(HERO_EFFECT_SPECS, rule.type)) return false

  const spec = HERO_EFFECT_SPECS[rule.type]

  if (rule.target && rule.target !== EFFECT_TARGET.BRANCH_TARGET && !spec.targets.includes(rule.target)) return false

  const nested = [...rule.options ?? [], ...rule.branches ?? []]

  return (rule.effects ?? []).every(validHeroRule) && nested.every(group => group.effects.every(validHeroRule))
}

export function validHero(value: unknown): value is HeroDraft {
  if (!value || typeof value !== 'object') return false

  const hero = value as Partial<HeroDraft>

  return typeof hero.id === 'string' && !!hero.id && !officialHeroes.some(entry => entry.id === hero.id)
    && typeof hero.name === 'string' && !!hero.name.trim() && typeof hero.powerName === 'string' && !!hero.powerName.trim()
    && (hero.description === undefined || typeof hero.description === 'string')
    && (hero.passiveDescription === undefined || typeof hero.passiveDescription === 'string')
    && (hero.includedInGame === undefined || typeof hero.includedInGame === 'boolean')
    && FACTION_ORDER.includes(hero.faction ?? '') && Number.isSafeInteger(hero.cost) && hero.cost! >= 0
    && (hero.artwork === undefined || isArtwork(hero.artwork)) && Array.isArray(hero.conditions) && validConditions(hero.conditions)
    && Array.isArray(hero.dialogues) && hero.dialogues.every(line => typeof line === 'string')
    && validAbilities(hero.abilities, CARD_TYPES.UNIT, undefined, true) && hero.abilities.length > 0
    && hero.abilities.every(row => row.kind !== ABILITY_KIND.AURA && (!hasEffectRule(row) || validHeroRule(row.rule)))
    && hero.abilities.every(row => row.kind === ABILITY_KIND.CONTINUOUS || (row.kind === ABILITY_KIND.TRIGGERED && row.rule.trigger === TRIGGER.PLAY))
}

export function parseWorkshopHero(value: unknown): HeroDraft {
  const hero = migrateWorkshopEffects(value, true)

  if (!validHero(hero)) throw new Error('Invalid workshop hero')

  return hero
}

const library = createDraftLibrary(STORAGE_KEY, parseWorkshopHero)
export const loadHeroDrafts = library.list

export function saveHeroDraft(draft: HeroDraft) {
  if (!validHero(draft)) throw new Error('Invalid workshop hero')

  return library.update(draft.id, previous => previous ? { ...draft, includedInGame: previous.includedInGame } : draft)
}

export function deleteHeroDraft(id: string) {
  return library.update(id, () => undefined)
}

export function addHeroDraft(draft: HeroDraft) {
  if (!validHero(draft)) throw new Error('Invalid workshop hero')

  const heroes = library.update(draft.id, previous => previous ?? draft)

  return { heroes, added: heroes.includes(draft) }
}

export function setWorkshopHeroIncluded(heroId: string, includedInGame: boolean) {
  return library.update(heroId, hero => {
    if (!hero) throw new Error(`Unknown workshop hero: ${heroId}`)

    return { ...hero, includedInGame }
  })
}

export function hasActivePower(hero: Pick<HeroDraft, 'abilities'>) {
  return hero.abilities.some(row => row.kind === ABILITY_KIND.TRIGGERED)
}

export function heroDefinition(draft: HeroDraft): HeroDefinition {
  const effects = draft.abilities.filter(hasEffectRule)
  const passive = effects.filter(row => row.kind === ABILITY_KIND.CONTINUOUS).map(row => battleEffect(row.rule))
  const valueModifiers = draftValueModifiers(draft.abilities)
  const costModifiers = draftCostModifiers(draft.abilities)
  const active = effects.filter(row => row.kind === ABILITY_KIND.TRIGGERED).map(row => {
    const effect = battleEffect(row.rule)

    delete effect.trigger

    return effect
  })

  return { id: draft.id, faction: draft.faction, maxHealth: BATTLE_RULES.HERO_HEALTH,
    portraitUrl: draft.artwork?.url, portraitCrop: draft.artwork?.crop,
    power: { cost: draft.cost, conditions: battleConditions(draft.conditions), effects: active,
      ...(passive.length || costModifiers.length || valueModifiers.length ? { passive: { effects: passive, costModifiers, ...(valueModifiers.length && { valueModifiers }) } } : {}) } }
}

export function heroEditorText(base: GameText): GameText {
  const labels = base.workshopEffects
  const costText = base.workshop.heroCostText

  return { ...base, workshopEffects: { ...labels,
    triggers: { ...labels.triggers, [TRIGGER.FRIENDLY_SPELL_PLAYED]: base.workshop.heroSpellPlayed },
    continuousEffects: {
      ...labels.continuousEffects,
      [CONTINUOUS_EFFECT.COST_INCREASE]: { ...labels.continuousEffects.costIncrease, text: costText.costIncrease },
      [CONTINUOUS_EFFECT.COST_DECREASE]: { ...labels.continuousEffects.costDecrease, text: costText.costDecrease },
    },
  } }
}

export function heroPowerPreview(draft: HeroDraft, text: GameText) {
  const power = heroDefinition(draft).power
  const preview = abilityPreview({ ...draft, name: draft.powerName || text.workshop.powerName }, power, text)

  if (draft.description === undefined && draft.passiveDescription === undefined) return preview

  const source = { ...preview.source, text: draft.description ?? preview.source.text,
    passiveText: draft.passiveDescription ?? preview.source.passiveText }

  return { ...preview, ...descriptionPreview(source, power, text, draft.id), source }
}

export function loadIncludedHeroes() {
  try {
    return loadHeroDrafts().entries.filter(hero => hero.includedInGame !== false)
  } catch (error) {
    console.error('Could not load workshop heroes', error)

    return []
  }
}

export function withWorkshopHeroes(base: GameText, drafts = loadIncludedHeroes()) {
  try {
    const localized = heroEditorText(base)
    const included = drafts.flatMap(hero => {
      try {
        const preview = heroPowerPreview(hero, localized)

        if (!preview.valid) throw new Error(`Invalid workshop hero description: ${hero.id}`)

        return [{ definition: heroDefinition(hero), template: preview.source, copy: { name: hero.name, dialogues: hero.dialogues, power: preview.copy } }]
      } catch (error) {
        console.error('Could not include workshop hero', hero.id, error)

        return []
      }
    })
    const copies = included.map(entry => [entry.definition.id, entry.copy])

    setWorkshopHeroes(included.map(entry => entry.definition))

    const powerTemplates = { ...base.powerTemplates, ...Object.fromEntries(included.map(entry => [entry.definition.id, entry.template])) }

    return { ...base, powerTemplates, heroes: { ...base.heroes, ...Object.fromEntries(copies) } }
  } catch (error) {
    console.error('Could not load workshop heroes', error)
    setWorkshopHeroes([])

    return base
  }
}
