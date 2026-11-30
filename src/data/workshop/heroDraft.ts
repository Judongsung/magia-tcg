import { BATTLE_RULES } from '../../constants/battle/rules.ts'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { EFFECT_TARGET, TRIGGER } from '../../constants/cards/effects.ts'
import { FACTION, FACTION_ORDER } from '../../constants/factions.ts'
import { ABILITY_KIND, CONTINUOUS_EFFECT } from '../../constants/workshop.ts'
import type { CardEffect } from '../../game/cards/definition.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { GameText } from '../../locales/types.ts'
import { officialHeroes, setWorkshopHeroes } from '../heroes/index.ts'
import { validAbilities, hasEffectRule, type DraftAbility } from './effects/abilities.ts'
import { battleConditions, battleEffect, draftCostModifiers, type CardDraftArtwork } from './cardDraft.ts'
import { abilityPreview } from './effects/effectCopy.ts'
import { HERO_EFFECT_SPECS, validConditions, type DraftCondition } from './effects/effectRules.ts'
import { isArtwork } from './savedCards.ts'

const STORAGE_KEY = 'magia-tcg.workshop.heroes'
const DEFAULT_POWER_COST = 2

export interface HeroDraft {
  id: string
  name: string
  faction: string
  artwork?: CardDraftArtwork
  powerName: string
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
  if (!Object.hasOwn(HERO_EFFECT_SPECS, rule.type)) return false

  const spec = HERO_EFFECT_SPECS[rule.type]

  if (rule.target && rule.target !== EFFECT_TARGET.BRANCH_TARGET && !spec.targets.includes(rule.target)) return false

  const nested = [...rule.options ?? [], ...rule.branches ?? []]

  return nested.every(group => group.effects.every(validHeroRule))
}

export function validHero(value: unknown): value is HeroDraft {
  if (!value || typeof value !== 'object') return false

  const hero = value as Partial<HeroDraft>

  return typeof hero.id === 'string' && !!hero.id && !officialHeroes.some(entry => entry.id === hero.id)
    && typeof hero.name === 'string' && !!hero.name.trim() && typeof hero.powerName === 'string' && !!hero.powerName.trim()
    && (hero.includedInGame === undefined || typeof hero.includedInGame === 'boolean')
    && FACTION_ORDER.includes(hero.faction ?? '') && Number.isSafeInteger(hero.cost) && hero.cost! >= 0
    && (hero.artwork === undefined || isArtwork(hero.artwork)) && Array.isArray(hero.conditions) && validConditions(hero.conditions)
    && Array.isArray(hero.dialogues) && hero.dialogues.every(line => typeof line === 'string')
    && validAbilities(hero.abilities, CARD_TYPES.UNIT) && hero.abilities.length > 0
    && hero.abilities.every(row => !hasEffectRule(row) || validHeroRule(row.rule))
    && hero.abilities.every(row => row.kind === ABILITY_KIND.CONTINUOUS || (row.kind === ABILITY_KIND.TRIGGERED && row.rule.trigger === TRIGGER.PLAY))
}

export function loadHeroDrafts(): HeroDraft[] {
  const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')

  if (!Array.isArray(saved) || !saved.every(validHero) || new Set(saved.map(hero => hero.id)).size !== saved.length) {
    throw new Error('Invalid workshop hero library')
  }

  return saved
}

export function saveHeroDraft(draft: HeroDraft) {
  if (!validHero(draft)) throw new Error('Invalid workshop hero')

  const heroes = loadHeroDrafts()
  const index = heroes.findIndex(hero => hero.id === draft.id)

  if (index < 0) heroes.push(draft)
  else heroes[index] = { ...draft, includedInGame: heroes[index].includedInGame }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(heroes))

  return heroes
}

export function deleteHeroDraft(id: string) {
  const heroes = loadHeroDrafts().filter(hero => hero.id !== id)

  localStorage.setItem(STORAGE_KEY, JSON.stringify(heroes))

  return heroes
}

export function addHeroDraft(draft: HeroDraft) {
  if (!validHero(draft)) throw new Error('Invalid workshop hero')

  const heroes = loadHeroDrafts()

  if (heroes.some(hero => hero.id === draft.id)) return { heroes, added: false }

  heroes.push(draft)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(heroes))

  return { heroes, added: true }
}

export function setWorkshopHeroIncluded(heroId: string, includedInGame: boolean) {
  const heroes = loadHeroDrafts()
  const index = heroes.findIndex(hero => hero.id === heroId)

  if (index < 0) throw new Error(`Unknown workshop hero: ${heroId}`)

  heroes[index] = { ...heroes[index], includedInGame }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(heroes))

  return heroes
}

export function heroDefinition(draft: HeroDraft): HeroDefinition {
  const effects = draft.abilities.filter(hasEffectRule)
  const passive = effects.filter(row => row.kind === ABILITY_KIND.CONTINUOUS).map(row => battleEffect(row.rule))
  const costModifiers = draftCostModifiers(draft.abilities)
  const active = effects.filter(row => row.kind === ABILITY_KIND.TRIGGERED).map(row => {
    const effect = battleEffect(row.rule)

    delete effect.trigger

    return effect
  })

  return { id: draft.id, faction: draft.faction, maxHealth: BATTLE_RULES.HERO_HEALTH,
    portraitUrl: draft.artwork?.url, portraitCrop: draft.artwork?.crop,
    power: { cost: draft.cost, conditions: battleConditions(draft.conditions), effects: active,
      ...(passive.length || costModifiers.length ? { passive: { effects: passive, costModifiers } } : {}) } }
}

export function heroEditorText(base: GameText): GameText {
  const labels = base.workshopEffects
  const costText = base.workshop.heroCostText

  return { ...base, workshopEffects: { ...labels,
    triggers: { ...labels.triggers, [TRIGGER.FRIENDLY_SPELL_PLAYED]: base.workshop.heroSpellPlayed },
    continuousEffects: {
      [CONTINUOUS_EFFECT.COST_INCREASE]: { ...labels.continuousEffects.costIncrease, text: costText.costIncrease },
      [CONTINUOUS_EFFECT.COST_DECREASE]: { ...labels.continuousEffects.costDecrease, text: costText.costDecrease },
    },
  } }
}

export function heroPowerPreview(draft: HeroDraft, text: GameText) {
  return abilityPreview({ ...draft, name: draft.powerName || text.workshop.powerName }, heroDefinition(draft).power, text)
}

export function withWorkshopHeroes(base: GameText) {
  try {
    const drafts = loadHeroDrafts().filter(hero => hero.includedInGame !== false)
    const localized = heroEditorText(base)
    const copies = drafts.map(hero => [hero.id, { name: hero.name, dialogues: hero.dialogues, power: heroPowerPreview(hero, localized).copy }])

    setWorkshopHeroes(drafts.map(heroDefinition))

    return { ...base, heroes: { ...base.heroes, ...Object.fromEntries(copies) } }
  } catch (error) {
    console.error('Could not load workshop heroes', error)
    setWorkshopHeroes([])

    return base
  }
}
