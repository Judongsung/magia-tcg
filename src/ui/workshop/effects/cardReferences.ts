import { createContext } from 'react'
import { cards } from '../../../data/cards/index.ts'
import type { CardDefinition } from '../../../game/cards/definition.ts'

export const WorkshopCardReferences = createContext<readonly CardDefinition[]>(cards)
