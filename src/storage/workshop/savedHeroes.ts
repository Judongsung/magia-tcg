import { createDraftLibrary } from './draftLibrary.ts'
import { GAME_STORAGE_PREFIX } from '../../constants/storage.ts'
import { parseWorkshopHero, validHero, type HeroDraft } from '../../workshop/heroDraft.ts'

const STORAGE_KEY = `${GAME_STORAGE_PREFIX}workshop.heroes`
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

export function loadIncludedHeroes() {
  try {
    return loadHeroDrafts().entries.filter(hero => hero.includedInGame !== false)
  } catch (error) {
    console.error('Could not load workshop heroes', error)

    return []
  }
}
