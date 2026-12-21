import { BATTLE_RULES } from '../../../src/constants/battle/rules.ts'
import { STATE_EDGE_TYPES, type RelationEdge } from './relations.ts'

export const BOARD_REFERENCE = {
  SOURCE: 'boardSource', LAST: 'lastSlot', PLACED: 'placedSlot', OCCUPANT: 'occupant',
} as const
export type BoardReference = typeof BOARD_REFERENCE[keyof typeof BOARD_REFERENCE]
const RELATIVE = 'relative'
const SIDES = 2
const WIDTH = BATTLE_RULES.BOARD_SLOTS
const DISTANCES = WIDTH * 2 - 1
const REFERENCES = [...STATE_EDGE_TYPES, ...Object.values(BOARD_REFERENCE)]
export const SPATIAL_EDGE_TYPES = [...REFERENCES,
  ...Array.from({ length: SIDES * SIDES * DISTANCES }, (_, i) => RELATIVE + '.' + i)]

export function isSpatial(types?: readonly string[]) {
  return types?.length === SPATIAL_EDGE_TYPES.length && types[REFERENCES.length] === SPATIAL_EDGE_TYPES[REFERENCES.length]
}

export function referenceEdge(edges: RelationEdge[], from: number, to: number, kind: BoardReference) {
  edges.push([from, to, REFERENCES.indexOf(kind)])
}

// The lane list is in the decision maker's left-to-right order on both rows.
// Only the difference is a learned feature. Token IDs are used for addressing.
const CELLS = Array.from({ length: WIDTH * SIDES }, (_, i) => i)
const OFFSETS = CELLS.flatMap(i => CELLS.map(j => {
  const pair = Math.floor(i / WIDTH) * SIDES + Math.floor(j / WIDTH)
  const distance = j % WIDTH - i % WIDTH

  return [i, j, REFERENCES.length + pair * DISTANCES + distance + WIDTH - 1] as const
}))

export function spatialEdges(edges: RelationEdge[], lanes: number[]) {
  if (lanes.length !== CELLS.length || new Set(lanes).size !== lanes.length) throw new Error('Invalid board lanes')

  return edges.concat(OFFSETS.map(([i, j, type]): RelationEdge => [lanes[i], lanes[j], type]))
}
