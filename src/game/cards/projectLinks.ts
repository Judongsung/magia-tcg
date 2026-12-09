import { CARD_TYPES } from '../../constants/cards/definition.ts'
import type { CardDefinition } from './definition.ts'

export function validProjectChain(source: string, nextId: string | undefined, references: ReadonlyMap<string, Pick<CardDefinition, 'type' | 'project'>> | null) {
  const seen = new Set([source])
  let id = nextId

  while (id !== undefined) {
    if (typeof id !== 'string' || !id || seen.has(id)) return false
    if (!references) return true

    const next = references.get(id)

    if (next?.type !== CARD_TYPES.PROJECT) return false
    seen.add(id)
    id = next.project?.nextProjectId
  }

  return true
}
