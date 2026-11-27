import { localeFiles } from '#locale-files'
import type { GameText } from './types.ts'

export const baseLocale = 'ko'
export const availableLocales = [...new Set(Object.keys(localeFiles).map(path => path.split('/')[1]))]

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// A partial translation inherits individual fields. Dialogue lists are translated as a unit.
function overlay(base: unknown, translation: unknown, path: string): unknown {
  if (translation === undefined) return base
  if (typeof base === 'string' && typeof translation === 'string') {
    const parameters = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1])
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

export function getGameText(locale = baseLocale): GameText {
  let result: unknown = readLocale(baseLocale)
  const [language] = locale.split('-')
  for (const candidate of new Set([language, locale])) {
    if (candidate !== baseLocale && availableLocales.includes(candidate)) {
      result = overlay(result, readLocale(candidate), candidate)
    }
  }
  // The base pack is checked against every definition by check:locales at build time.
  return result as GameText
}
