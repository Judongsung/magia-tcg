import type { GameText } from '../locales/types.ts'
import { setWorkshopHeroes } from '../game/heroes/registry.ts'
import { loadIncludedHeroes } from '../storage/workshop/savedHeroes.ts'
import { heroDefinition, heroEditorText, heroPowerPreview } from './heroDraft.ts'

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
