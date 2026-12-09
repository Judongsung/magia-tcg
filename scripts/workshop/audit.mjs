import { DEVELOPMENT_UPDATE } from '../../src/constants/development.ts'
import { officialCards } from '../../src/data/cards/index.ts'
import { reidentifyCatalogSource } from '../../src/data/developmentCatalog.ts'
import { catalogCardDraft } from '../../src/data/workshop/catalogAbilities.ts'
import { DRAFT_CARD_FACTIONS, draftCardDefinition, validCardAbilities, workshopCardReferences } from '../../src/data/workshop/cardDraft.ts'
import { validAbilities } from '../../src/data/workshop/effects/abilities.ts'
import { draftPreview } from '../../src/data/workshop/effects/effectCopy.ts'
import { WORKSHOP_PROJECT_STATS } from '../../src/data/workshop/effects/effectSpecs.ts'
import { validConditions } from '../../src/data/workshop/effects/effectValidation.ts'
import { workshopReferenceText } from '../../src/data/workshop/includedCards.ts'
import { parseWorkshopCard } from '../../src/data/workshop/savedCards.ts'
import { getGameText } from '../../src/locales/index.ts'
import { withEditorControls } from './controls.mjs'

const serialized = value => JSON.parse(JSON.stringify(value))

function differences(before, after, path = '') {
  if (before === after) return []
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object'
    || Array.isArray(before) !== Array.isArray(after)) return [path]

  const keys = new Set([...Object.keys(before), ...Object.keys(after)])

  return [...keys].flatMap(key => {
    const location = path ? path + '.' + key : key

    if (Array.isArray(before[key]) && after[key] === undefined && before[key].length) return differences(before[key], [], location)
    // Choice labels are localized separately for official cards.
    if (key === 'name' && /\.options\.\d+$/.test(path) && !Object.hasOwn(before, key)) return []

    return differences(before[key], after[key], location)
  })
}

function invalidFields(draft, references) {
  const invalid = []

  if (!DRAFT_CARD_FACTIONS.includes(draft.faction)) invalid.push('faction')
  if (new Set(draft.tags).size !== draft.tags.length) invalid.push('tags')
  if (draft.projectStat !== undefined && !WORKSHOP_PROJECT_STATS.includes(draft.projectStat)) invalid.push('projectStat')
  for (const key of ['conditions', 'admissionConditions']) {
    if (!validConditions(draft[key], references)) invalid.push(key)
  }
  draft.abilities.forEach((row, index) => {
    if (!validAbilities([row], draft.type, references)) invalid.push(`abilities.${index}.${row.rule?.type ?? row.kind}`)
  })

  return invalid.length ? invalid : ['draft']
}

export function auditCard(card, text, missingControls) {
  // Catalog ordering, token classification and illustration storage are outside the effect contract.
  const { artUrl: _art, artCrop: _crop, discoveryOrder: _order, token: _token, ...rules } = card
  const source = reidentifyCatalogSource({
    type: DEVELOPMENT_UPDATE.CARD, definition: rules, copy: text.cardTemplates[card.id],
  }, 'workshop-' + card.id)
  const draft = serialized(catalogCardDraft(source))
  const references = workshopCardReferences([draft])
  const missing = missingControls(draft)
  let restored
  let invalid = []

  try {
    restored = parseWorkshopCard(draft)
  } catch (error) {
    if (error.message !== 'Invalid workshop card') throw error
    invalid = invalidFields(draft, references)
  }
  if (restored) {
    if (!validCardAbilities(restored, references)) invalid = invalidFields(restored, references)
    else if (!draftPreview(restored, workshopReferenceText(text, [restored]), references).valid) invalid.push('preview')
  }

  const rebuilt = serialized(draftCardDefinition(restored ?? draft))
  const changed = differences(source.definition, rebuilt)

  return { changed, invalid, missing }
}

export async function auditWorkshop() {
  const text = getGameText()

  return withEditorControls(text, missingControls => {
    const gaps = {}

    for (const card of officialCards) {
      const checks = auditCard(card, text, missingControls)
      const issues = Object.fromEntries(Object.entries(checks).filter(([, paths]) => paths.length))

      if (Object.keys(issues).length) gaps[card.id] = issues
    }

    return { total: officialCards.length, gaps }
  })
}
