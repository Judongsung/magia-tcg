import { createContext } from 'react'
import { officialCards } from '../../../data/cards/index.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'

export const WorkshopCardReferences = createContext<readonly CardDefinition[]>(officialCards)
