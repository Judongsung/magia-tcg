import { vector, type CardSpec } from '../model.ts'
import { CARD_ROLES, type CardSelections } from './selectedCards.ts'

const METHOD = { BEFORE: 'before', AFTER: 'after' } as const

export function compileCards(spec: CardSpec, hidden: number) {
  const width = spec.bias.length
  const columns = new Map(spec.columns.map((key, i) => [key, i]))
  if (!width || !columns.size || columns.size !== spec.columns.length ||
    JSON.stringify(spec.roles) !== JSON.stringify(CARD_ROLES) || !Object.values<string>(METHOD).includes(spec.method)) {
    throw new Error('Invalid selected card encoder')
  }
  const bias = vector(spec.bias, width)
  const weights = vector(spec.weights, columns.size * width)
  const projection = vector(spec.projection, CARD_ROLES.length * hidden * width)
  const individual = spec.method === METHOD.AFTER

  // The affine layer commutes with averaging, so both models can share a
  // single projection per distinct card. Only the position of ReLU changes.
  function project(card: Record<string, number>) {
    const row = Float64Array.from(bias)
    for (const [key, value] of Object.entries(card)) {
      const j = columns.get(key)
      if (j === undefined) continue
      const x = Math.fround(Math.sign(value) * Math.log1p(Math.abs(value)))
      for (let i = 0; i < width; i++) row[i] += x * weights[i * columns.size + j]
    }
    if (individual) for (let i = 0; i < width; i++) row[i] = Math.max(0, row[i])

    return row
  }

  return (selections: CardSelections | undefined, count: number) => {
    if (!selections) throw new Error('Missing selected card inputs')
    const rows = selections.cards.map(project)
    const offsets = new Array<Float32Array | undefined>(count)
    const average = new Float64Array(width)
    for (const [candidate, role, indices] of selections.groups) {
      const group = CARD_ROLES.indexOf(role)
      if (candidate < 0 || candidate >= count || group < 0 || !indices.length) throw new Error('Invalid selected card group')
      const output = offsets[candidate] ??= new Float32Array(hidden)
      average.fill(0)
      for (const index of indices) {
        const row = rows[index]
        for (let i = 0; i < width; i++) average[i] += row[i]
      }
      for (let i = 0; i < width; i++) average[i] = Math.max(0, average[i] / indices.length)
      let k = group * hidden * width
      for (let j = 0; j < hidden; j++) {
        let sum = 0
        for (let i = 0; i < width; i++) sum += average[i] * projection[k++]
        output[j] += sum
      }
    }

    return offsets
  }
}
