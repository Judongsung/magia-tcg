import { createContext } from 'react'
import { officialCards } from '../../../catalog/cards/index.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'

export const WorkshopCardReferences = createContext<readonly CardDefinition[]>(officialCards)
