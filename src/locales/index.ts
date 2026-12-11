import { localeFiles } from '#locale-files'
import { DECK_CARD_TAGS } from '../constants/cards/definition.ts'
import { DECK_LIMITS } from '../constants/decks.ts'
import { BASE_LOCALE } from '../constants/locales.ts'
import { officialCardsById } from '../catalog/cards/index.ts'
import { findHero } from '../game/heroes/registry.ts'
import { appendPassiveAbilities, renderRuleText, resolveAbilityText } from './abilityTemplate.ts'
import type { GameText } from './types.ts'

export { BASE_LOCALE }
export const availableLocales = [...new Set(Object.keys(localeFiles).map(path => path.split('/')[1]))]

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// A partial translation inherits individual fields. Dialogue lists are translated as a unit.
function overlay(base: unknown, translation: unknown, path: string): unknown {
  if (translation === undefined) return base
  if (typeof base === 'string' && typeof translation === 'string') {
    const parameters = (value: string) => [...value.matchAll(/\{([^{}:]+)(?::[^{}]+)?\}/g)].map(match => match[1])
    const expected = [...new Set(parameters(base))].sort()
    const actual = [...new Set(parameters(translation))].sort()

    if (expected.join(',') !== actual.join(',')) throw new Error(`Template parameters differ at ${path}`)

    return translation
  }
  if (Array.isArray(base) && Array.isArray(translation) && translation.every(line => typeof line === 'string')) {
    return translation
  }
  if (!isObject(base) || !isObject(translation)) throw new Error(`Invalid translation at ${path}`)

  const result = { ...base }

  for (const [key, value] of Object.entries(translation)) {
    if (!Object.hasOwn(base, key)) throw new Error(`Unknown translation key: ${path}.${key}`)
    result[key] = overlay(base[key], value, `${path}.${key}`)
  }

  return result
}

function readLocale(locale: string) {
  const entries: Record<string, unknown> = {}
  const cards: Record<string, unknown> = {}

  for (const [path, file] of Object.entries(localeFiles)) {
    if (!path.startsWith(`./${locale}/`)) continue
    if (!isObject(file)) throw new Error(`Expected a translation object in ${path}`)

    const filename = path.slice(locale.length + 3)

    if (filename.startsWith('cards/')) {
      for (const [id, entry] of Object.entries(file)) {
        if (Object.hasOwn(cards, id)) throw new Error(`Duplicate card translation: ${path} (${id})`)
        cards[id] = entry
      }
    } else {
      entries[filename.slice(0, -'.json'.length)] = file
    }
  }

  return { ...entries, cards }
}

export function getGameText(locale = BASE_LOCALE): GameText {
  let result: unknown = readLocale(BASE_LOCALE)
  const [language] = locale.split('-')

  for (const candidate of new Set([language, locale])) {
    if (candidate !== BASE_LOCALE && availableLocales.includes(candidate)) {
      result = overlay(result, readLocale(candidate), candidate)
    }
  }

  // The base pack is checked against every definition by check:locales at build time.
  const text = result as GameText
  const keywords = { ...text.keywords }

  for (const id of Object.values(DECK_CARD_TAGS)) {
    const keyword = keywords[id]

    keywords[id] = { ...keyword, text: keyword.text.replaceAll('{limit}', String(DECK_LIMITS[id])) }
  }
  for (const [id, keyword] of Object.entries(keywords)) {
    keywords[id] = { ...keyword, ...renderRuleText(keyword.text, undefined, { keywords, cards: text.cards }, `keywords.${id}.text`) }
  }

  const cards = Object.fromEntries(Object.entries(text.cards).map(([id, copy]) => {
    const card = officialCardsById.get(id)

    if (!card) throw new Error(`Unknown localized card: ${id}`)

    return [id, resolveAbilityText(copy, card, { keywords, cards: text.cards }, id)]
  }))
  const heroText = Object.fromEntries(Object.entries(text.heroes).map(([id, copy]) => {
    const hero = findHero(id)

    if (!hero) throw new Error(`Unknown localized hero: ${id}`)

    const { passiveText, ...activeText } = copy.power

    if (hero.power.passive && !passiveText?.trim()) throw new Error(`Missing passive power description: ${id}`)

    const active = resolveAbilityText(activeText, hero.power, { keywords, cards: text.cards }, id)
    const passive = passiveText && renderRuleText(passiveText, hero.power, { keywords, cards: text.cards }, `${id}.passiveText`)
    const power = passive ? appendPassiveAbilities(active, [passive.textParts ?? [passive.text]], keywords) : active

    return [id, { ...copy, power }]
  }))

  const powerTemplates = Object.fromEntries(Object.entries(text.heroes).map(([id, hero]) => [id, hero.power]))

  return { ...text, keywords, cardTemplates: text.cards, powerTemplates, cards, heroes: heroText }
}
