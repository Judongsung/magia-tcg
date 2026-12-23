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
const offsets = Array.from({ length: SIDES * SIDES * DISTANCES }, (_, i) => RELATIVE + '.' + i)
export const SPATIAL_EDGE_TYPES = [...REFERENCES, ...offsets]
export const OBJECT_EDGE = {
  COPY: 'copyOf', REF: 'references', EXCLUDE: 'exclude', MODIFIED: 'modified', PRIMARY: 'primary', FALLBACK: 'fallback',
  CHOICE: 'choice', TARGET: 'target', BUFF: 'buff', DESTROY: 'destroy', EFFECT: 'activeEffect',
} as const
export type ObjectEdge = typeof OBJECT_EDGE[keyof typeof OBJECT_EDGE]
const OBJECT_TYPES = Object.values(OBJECT_EDGE).flatMap(key => [key, key + '.reverse'])
export const OBJECT_EDGE_TYPES = [...REFERENCES, ...OBJECT_TYPES, ...offsets]
export const EFFECT_EDGE = {
  SOURCE: 'effectSource', POTENTIAL: 'potentialModifier', ACTIVE: 'activeModifier',
} as const
export type EffectEdge = typeof EFFECT_EDGE[keyof typeof EFFECT_EDGE]
const EFFECT_TYPES = Object.values(EFFECT_EDGE).flatMap(key => [key, key + '.reverse'])
export const E12_EDGE_TYPES = [...REFERENCES, ...OBJECT_TYPES, ...EFFECT_TYPES, ...offsets]

export function effectRelation(edges: RelationEdge[], from: number, to: number, kind: EffectEdge) {
  const type = E12_EDGE_TYPES.indexOf(kind)
  edges.push([from, to, type], [to, from, type + 1])
}

export function objectEdge(edges: RelationEdge[], from: number, to: number, kind: ObjectEdge) {
  const type = OBJECT_EDGE_TYPES.indexOf(kind)
  edges.push([from, to, type], [to, from, type + 1])
}

export function isSpatial(types?: readonly string[]) {
  return !!types && types.at(-1) === offsets.at(-1) && types[types.length - offsets.length] === offsets[0]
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

export function spatialEdges(edges: RelationEdge[], lanes: number[], objects = false, structured = false) {
  if (lanes.length !== CELLS.length || new Set(lanes).size !== lanes.length) throw new Error('Invalid board lanes')

  const shift = (objects ? OBJECT_TYPES.length : 0) + (structured ? EFFECT_TYPES.length : 0)

  return edges.concat(OFFSETS.map(([i, j, type]): RelationEdge => [lanes[i], lanes[j], type + shift]))
}
