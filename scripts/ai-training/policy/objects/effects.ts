import { EFFECT } from '../../../../src/constants/cards/effects.ts'
import { searchGroups } from '../../../../src/game/battle/effects/cards/searchCard.ts'
import { targetCandidates } from '../../../../src/game/battle/effects/targets.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import type { CardEffect } from '../../../../src/game/cards/definition.ts'
import { isChosenTarget } from '../../../../src/game/cards/effectSpecs.ts'
import type { HeroPowerDefinition } from '../../../../src/game/heroes/definition.ts'
import type { DefinitionTable } from '../definitions.ts'
import type { ObjectWriter } from '../observation.ts'
import type { RelationEdge } from '../relations.ts'
import { objectEdge, OBJECT_EDGE as EDGE } from '../spatial.ts'

const DESTROY = new Set<string>([EFFECT.DESTROY_AND_EXILE, EFFECT.DESTROY_EQUIPMENT, EFFECT.DESTROY_WEAKER_ENEMY])

export function effectEdge(effect?: string) {
  if (effect === EFFECT.BUFF) return EDGE.BUFF
  if (effect && DESTROY.has(effect)) return EDGE.DESTROY

  return EDGE.REF
}

// Relations mean compatibility in the current view, never that a trigger is guaranteed to fire.
export function connectEffects(view: BattleState, owner: PlayerIndex, origin: { token: number; instance?: number },
  record: DefinitionTable['records'][number], edges: RelationEdge[], byId: Map<number, number>,
  deck: Map<number, number>, write: ObjectWriter) {
  const player = view.players[owner]
  const { token, instance } = origin
  const power = record.rules.power as HeroPowerDefinition | undefined
  const rules = record.rules.effects as CardEffect[] | undefined
  let search = 0
  let once = 0

  function linkSearch(effect: CardEffect) {
    const counts = { primary: 0, fallback: 0, deck: 0, grave: 0, exile: 0, modified: 0 }
    for (const group of searchGroups(view, player, effect)) {
      const primary = counts.primary === 0
      for (const entry of group) {
        if (effect.excludeSource && entry.instanceId === instance) continue
        const target = deck.get(entry.instanceId) ?? byId.get(entry.instanceId)
        if (target === undefined) throw new Error('Missing search endpoint')
        objectEdge(edges, token, target, primary ? EDGE.PRIMARY : EDGE.FALLBACK)
        if (primary) counts.primary++
        else counts.fallback++
        if (deck.has(entry.instanceId)) {
          counts.deck++
          if (Object.keys(entry).length > 2) counts.modified++
        } else if (player.graveyard.includes(entry)) counts.grave++
        else if (player.exile.includes(entry)) counts.exile++
      }
    }
    write(token, 'search/' + search++, { ...counts, empty: !counts.primary, combined: !!effect.combineSearchZones })
  }

  function visit(effects?: CardEffect[]) {
    for (const effect of effects ?? []) {
      if (effect.oncePerGameKey) {
        write(token, 'once/' + once++, { used: player.usedSummonKeys.includes(effect.oncePerGameKey) })
      }
      if (effect.type === EFFECT.SEARCH_CARD) linkSearch(effect)
      for (const selector of [effect.target, effect.secondaryTarget]) {
        if (!isChosenTarget(selector)) continue
        const role = effectEdge(effect.type)
        const kind = role === EDGE.REF ? EDGE.TARGET : role
        for (const id of targetCandidates(view, owner, instance ?? 0, selector, effect)) {
          const target = typeof id === 'number' ? byId.get(id) : undefined
          if (target !== undefined) objectEdge(edges, token, target, kind)
        }
      }
      visit(effect.effects)
      for (const choice of [...effect.options ?? [], ...effect.branches ?? []]) visit(choice.effects)
    }
  }
  visit(rules)
  visit(power?.effects)
  visit(power?.passive?.effects)
}
