import { useState } from 'react'
import { CARD_TYPES } from '../../constants/cards/definition.ts'
import { DEVELOPMENT_UPDATE } from '../../constants/development.ts'
import { OPTION_NUMBER_PLACEHOLDER } from '../../constants/workshop.ts'
import type { CatalogSource } from '../../data/developmentCatalog.ts'
import { applyCardDraft, applyHeroDraft, catalogCardDraft, catalogHeroDraft, catalogAbilities } from '../../data/workshop/catalogAbilities.ts'
import type { GameText } from '../../locales/types.ts'
import { AbilityFields } from '../workshop/effects/EffectFields.tsx'

export function CatalogAbilityFields({ source, text, onChange }: {
  source: CatalogSource; text: GameText; onChange: (source: CatalogSource) => void
}) {
  const signature = JSON.stringify(source)
  const [editor, setEditor] = useState(() => ({ signature, rows: catalogAbilities(source) }))
  const hero = source.type === DEVELOPMENT_UPDATE.HERO

  if (signature !== editor.signature) {
    setEditor({ signature, rows: catalogAbilities(source) })
  }

  return <AbilityFields heroPower={hero} rows={editor.rows} text={text}
    cardType={source.type === DEVELOPMENT_UPDATE.CARD ? source.definition.type : CARD_TYPES.UNIT}
    onChange={rows => {
      const label = (index: number) => text.workshopEffects.optionNumber.replace(OPTION_NUMBER_PLACEHOLDER, String(index + 1))
      const next = source.type === DEVELOPMENT_UPDATE.CARD
        ? applyCardDraft(source, { ...catalogCardDraft(source), abilities: rows }, label)
        : applyHeroDraft(source, { ...catalogHeroDraft(source), abilities: rows }, label)

      setEditor({ signature: JSON.stringify(next), rows })
      onChange(next)
    }} />
}
