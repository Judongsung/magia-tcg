import { CHOICE_KIND } from '../../../../src/constants/battle/input.ts'
import { EFFECT_TARGET } from '../../../../src/constants/cards/effects.ts'
import { BATTLE_ACTION, BATTLE_FIELD, HERO_TARGET } from '../../../../src/constants/battle/rules.ts'
import type { Candidate } from '../actions.ts'
import type { Entities } from '../entities.ts'
import { offeredId } from '../features.ts'
import { OBJECT_EDGE, objectEdge } from '../spatial.ts'

export function bindChoices(entities: Entities, candidates: Candidate[], byId: Map<number, number>,
  offers: Map<string, number>, heroes: number[], pending: number | undefined, summon: number | undefined,
  option: (source: number, path: string, value: string | number, order: number, group: number) => number) {
  const options = new Map<number, Map<string, Map<string | number, number>>>()
  for (const [i, { action, displays }] of candidates.entries()) {
    const refs = entities.refs[i]
    if (action.type === BATTLE_ACTION.SELECT_EFFECT && pending !== undefined) refs[0] = pending
    if (action.type === BATTLE_ACTION.PLACE_SUMMON && summon !== undefined) refs[0] = summon
    if (!(BATTLE_FIELD.CHOICES in action) || !action.choices) continue
    const heroTargets = refs.slice(2).filter(token => heroes.includes(token))
    refs.length = 2
    // Use the choice plan's insertion order, including interleaved roles.
    for (const [path, display] of displays ?? []) {
      const value = action.choices[path]
      const offered = offeredId(display, value)
      if (offered) {
        const token = offers.get(offered)
        if (token === undefined) throw new Error('Unbound offer ' + offered)
        refs.push(token)
      }
      // A card preview may itself stand for one branch of chooseOne. Plain
      // discovery has no display.cardId and does not encode an offer ordinal.
      if (display?.kind === CHOICE_KIND.OPTION || display?.cardId) {
        let groups = options.get(refs[0])
        if (!groups) options.set(refs[0], groups = new Map())
        let group = groups.get(path)
        if (!group) groups.set(path, group = new Map())
        if (!group.has(value)) {
          const token = option(refs[0], path, value, group.size + 1, [...groups.keys()].indexOf(path) + 1)
          if (refs[0] >= 0) objectEdge(entities.edges!, refs[0], token, OBJECT_EDGE.CHOICE)
          group.set(value, token)
        }
        refs.push(group.get(value)!)
      } else if (typeof value === 'number') {
        const target = byId.get(value)
        if (target !== undefined) refs.push(target)
      } else if (value === HERO_TARGET || value === EFFECT_TARGET.FRIENDLY_HERO) {
        const hero = heroes[Number(value === HERO_TARGET)]
        refs.push(hero)
        const automatic = heroTargets.indexOf(hero)
        if (automatic >= 0) heroTargets.splice(automatic, 1)
      }
    }
    refs.push(...heroTargets)
  }
}
