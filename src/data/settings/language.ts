import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import { availableLocales, BASE_LOCALE } from '../../locales/index.ts'

const LANGUAGE_STORAGE_KEY = `${GAME_STORAGE_PREFIX}settings.language`

export function loadLanguage(): string {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY)

    if (saved && availableLocales.includes(saved)) return saved
  } catch (error) {
    console.error('Could not load language setting', error)
  }

  return BASE_LOCALE
}

export function saveLanguage(language: string) {
  if (!availableLocales.includes(language)) throw new Error(`Unsupported language: ${language}`)

  localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
}
