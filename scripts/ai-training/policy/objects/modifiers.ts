import { BATTLE_VALUE, MODIFIER_SIDE } from '../../../../src/constants/battle/values.ts'
import { EFFECT } from '../../../../src/constants/cards/effects.ts'
import { usesValue } from '../../../../src/game/ai/cardEffects.ts'
import { battleCards } from '../../../../src/game/battle/cards/cardCatalog.ts'
import { effectOwner, opponent } from '../../../../src/game/battle/players.ts'
import type { BattleState, PlayerIndex } from '../../../../src/game/battle/types.ts'
import type { CardEffect } from '../../../../src/game/cards/definition.ts'
import type { ValueModifier } from '../../../../src/game/cards/valueModifier.ts'
import type { HeroPowerDefinition } from '../../../../src/game/heroes/definition.ts'
import type { DefinitionTable } from '../definitions.ts'
import type { RelationEdge } from '../relations.ts'
import { EFFECT_EDGE, effectRelation, type EffectEdge } from '../spatial.ts'

interface Source {
  token: number
  side: PlayerIndex
  record: DefinitionTable['records'][number]
}

// A species may be reachable only through a generator. Never enumerate a hidden deck or hand.
export function connectModifiers(view: BattleState, owner: PlayerIndex, edges: RelationEdge[], species: Map<string, number>[],
  heroes: number[], sources: Source[], active: number[]) {
  const cards = battleCards(view)
  const linked = new Set<string>()
  function connect(from: number, side: PlayerIndex, rule: ValueModifier, kind: EffectEdge) {
    const recipient = effectOwner(side, rule.side)
    const both = rule.side === MODIFIER_SIDE.BOTH

    function link(to: number, player: PlayerIndex, card: Parameters<typeof usesValue>[0]) {
      const key = from + '/' + to + '/' + kind
      if (linked.has(key)) return
      const normal = (both || player === recipient) && usesValue(card, rule)
      const reversed = rule.value === BATTLE_VALUE.STATUS_STACKS && (both || player !== recipient) && usesValue(card, rule, true)
      if (!normal && !reversed) return

      linked.add(key)
      effectRelation(edges, from, to, kind)
    }

    for (const player of [owner, opponent(owner)]) {
      for (const [id, token] of species[player]) link(token, player, cards.get(id)!)
    }
    for (const { token, record, side: player } of sources) {
      if (!heroes.includes(token)) continue
      const power = record.rules.power as HeroPowerDefinition | undefined
      if (!power) continue
      link(token, player, power)
      if (power.passive) link(token, player, power.passive)
    }
  }

  function visit(from: number, side: PlayerIndex, effects?: CardEffect[]) {
    for (const effect of effects ?? []) {
      if (effect.type === EFFECT.ADD_VALUE_MODIFIER && effect.modifier) {
        connect(from, side, effect.modifier, EFFECT_EDGE.POTENTIAL)
      }
      visit(from, side, effect.effects)
      for (const branch of [...effect.options ?? [], ...effect.branches ?? []]) visit(from, side, branch.effects)
    }
  }

  for (const { token, side, record } of sources) {
    if (side !== owner) continue
    const power = record.rules.power as HeroPowerDefinition | undefined
    visit(token, side, record.rules.effects as CardEffect[] | undefined)
    visit(token, side, power?.effects)
    visit(token, side, power?.passive?.effects)
  }
  view.valueModifiers?.forEach(({ owner: side, modifier }, i) => connect(active[i], side, modifier, EFFECT_EDGE.ACTIVE))
}
