import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { officialCardsById } from '../../src/data/cards/index.ts'
import { draftCardDefinition } from '../../src/data/workshop/cardDraft.ts'
import { ABILITY_KIND, CONTINUOUS_EFFECT } from '../../src/constants/workshop.ts'
import { EFFECT, EFFECT_TARGET } from '../../src/constants/cards/effects.ts'
import { newRule } from '../../src/data/workshop/effects/effectDraft.ts'

// Only compare form controls. Text in a heading, preview or description cannot prove editability.
const CONTROL = /<input\b[^>]*>|<option\b[^>]* selected=""[^>]*>[^<]*|<button\b[^>]* aria-label="[^"]*"[^>]*>/g
// Generated identifiers and translated labels are outside the control probe.
const INTERNAL_KEYS = new Set(['id', 'choiceId', 'textKey', 'targetKey', 'secondaryTargetKey', 'template'])
const DEFAULT_BRANCHES = newRule(EFFECT.BRANCH_BY_TARGET_KIND).branches

function* fields(value, path = []) {
  if (value === null || typeof value !== 'object') {
    yield path
    return
  }

  for (const [key, child] of Object.entries(value)) {
    if (key === 'name' && path.at(-2) === 'options') continue
    if (INTERNAL_KEYS.has(key) || child === undefined) continue
    if (path.at(-2) === 'branches' && (key === 'kind' || key === 'side') && DEFAULT_BRANCHES[path.at(-1)]?.[key] === child) continue

    yield* fields(child, [...path, key])
  }
}

function changedValue(value) {
  if (value === CONTINUOUS_EFFECT.COST_DECREASE) return CONTINUOUS_EFFECT.COST_INCREASE
  if (value === CONTINUOUS_EFFECT.COST_INCREASE || value === CONTINUOUS_EFFECT.VALUE_MODIFIER) return CONTINUOUS_EFFECT.COST_DECREASE
  if (value === null) return 1
  if (typeof value === 'number') return value + 1
  if (typeof value === 'boolean') return !value

  return ''
}

function missingControls(data, render) {
  const controls = input => renderToStaticMarkup(render(input)).match(CONTROL)?.join('\n')
  const initial = controls(data)
  const missing = []

  for (const path of fields(data)) {
    const copy = structuredClone(data)
    const parent = path.slice(0, -1).reduce((item, key) => item[key], copy)
    const key = path.at(-1)

    parent[key] = changedValue(parent[key])
    if (controls(copy) === initial) missing.push(path.join('.'))
  }

  return missing
}

// Vite loads the same TSX as both editors. Middleware mode never opens a listening port.
export async function withEditorControls(text, run) {
  const server = await createServer({
    configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
  })

  try {
    const load = file => server.ssrLoadModule('/src/ui/workshop/' + file + '.tsx')
    const { AbilityFields } = await load('effects/EffectFields')
    const { ConditionFields } = await load('effects/ConditionFields')
    const { CardRuleFields } = await load('cards/CardRuleFields')
    const { EquipmentFields } = await load('cards/EquipmentFields')
    const { WorkshopCardReferences } = await server.ssrLoadModule('/src/ui/workshop/effects/cardReferences.ts')

    return await run(draft => {
      // Keep self references and referenced official cards, without rendering hundreds of unrelated options per probe.
      const references = new Set([draftCardDefinition(draft)])
      for (const path of fields(draft)) {
        const value = path.reduce((item, key) => item[key], draft)
        const card = officialCardsById.get(value)

        if (card) references.add(card)
      }
      const catalog = [...references]
      const probe = (data, render) => missingControls(data, props =>
        createElement(WorkshopCardReferences, { value: catalog }, render(props)))
      const missing = []

      const { traits, projectStat, projectGoal, projectOptions } = draft

      if (traits && Object.keys(traits).length || projectStat !== undefined) {
        missing.push(...probe({ traits, projectStat, projectGoal, projectOptions }, changes =>
          createElement(CardRuleFields, { text, draft: { ...draft, ...changes } })))
      }
      for (const [index, row] of draft.abilities.entries()) {
        if (row.kind === ABILITY_KIND.REPLACEMENT) continue

        const { kind, id, ...data } = row
        const preceding = row.rule?.requiresTargetKey ? draft.abilities.slice(0, index) : []
        const render = props => createElement(AbilityFields, { text, rows: [...preceding, { kind, id, ...props }], cardType: draft.type })

        for (const path of probe(data, render)) missing.push(`abilities.${index}.${path}`)
      }
      for (const key of ['conditions', 'admissionConditions']) {
        if (draft[key]) missing.push(...probe({ [key]: draft[key] }, props =>
          createElement(ConditionFields, { text, conditions: props[key] })))
      }
      if (draft.equip) {
        const { target, ...equip } = draft.equip
        if (target !== EFFECT_TARGET.CHOSEN_FRIENDLY_UNIT) missing.push('equip.target')
        missing.push(...probe({ equip, preventLethalOnce: draft.preventLethalOnce }, props =>
          createElement(EquipmentFields, { text, ...props })))
      }

      return missing
    })
  } finally {
    await server.close()
  }
}
