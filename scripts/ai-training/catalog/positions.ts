import type { DatabaseSync } from 'node:sqlite'
import { officialCardsById } from '../../../src/catalog/cards/index.ts'
import { PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { effectiveCardCost } from '../../../src/game/battle/cards/cardCost.ts'
import type { BattleCard, BattleState, BattleUnit } from '../../../src/game/battle/types.ts'
import { insert } from './database.ts'

// Instance numbers are local to one game. Intern only projected values, never a mutable game object.
export function positionWriter(db: DatabaseSync) {
  const addPosition = db.prepare('INSERT INTO positions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
  const addZone = insert(db, 'INSERT INTO zones DEFAULT VALUES')
  const addMember = db.prepare('INSERT INTO zone_cards VALUES (?,?,?)')
  const addCard = insert(db, 'INSERT INTO card_states VALUES (NULL,?,?,?,?,?,?,?,?)')
  const addTag = db.prepare('INSERT INTO keywords VALUES (?,?)')
  const addStatus = db.prepare('INSERT INTO statuses VALUES (?,?,?,?,?,?)')
  const addModifier = db.prepare('INSERT INTO modifiers VALUES (?,?,?,?,?,?,?,?,?)')

  return function startGame() {
    const zones = new Map<string, number>()
    const cards = new Map<string, number>()

    function cardState(entry: BattleCard, cost: number | null) {
      const unit = entry as Partial<BattleUnit>
      const fields = [entry.instanceId, entry.cardId, cost, unit.attack ?? null, unit.health ?? null,
        unit.maxHealth ?? null, unit.attacked === undefined ? null : Number(unit.attacked), entry.returnTurn ?? null]
      const key = JSON.stringify([fields, unit.tags, entry.statuses, entry.statModifiers])
      const saved = cards.get(key)
      if (saved !== undefined) return saved

      const id = addCard(...fields)
      cards.set(key, id)
      for (const tag of new Set(unit.tags)) addTag.run(id, tag)
      for (const [name, s] of Object.entries(entry.statuses ?? {})) {
        addStatus.run(id, name, s.stacks, s.duration, s.applier, s.sourceId)
      }
      entry.statModifiers?.forEach((m, i) => {
        const source = m.source
        addModifier.run(id, i, m.attack, m.health, m.remainingTurns ?? null, source?.cardId ?? null,
          source?.instanceId ?? null, source?.owner ?? null, source?.effectPath ?? null)
      })

      return id
    }

    function zone(entries: (BattleCard | null)[], cost?: (entry: BattleCard) => number) {
      const ids = entries.map(c => c && cardState(c, cost?.(c) ?? null))
      const key = ids.join(',')
      const saved = zones.get(key)
      if (saved !== undefined) return saved

      const id = addZone()
      zones.set(key, id)
      ids.forEach((card, slot) => { if (card !== null) addMember.run(id, slot, card) })

      return id
    }

    return (decision: number, state: BattleState) => {
      for (const seat of PLAYER_INDICES) {
        const p = state.players[seat]
        const hand = zone(p.hand, c => effectiveCardCost(c, officialCardsById.get(c.cardId)!, state, seat))

        addPosition.run(decision, seat, p.health, p.maxHealth, p.mana, p.maxMana, p.deck.length,
          p.fatigue, Number(p.powerUsed), p.project?.cardId ?? null, p.project?.progress ?? null,
          zone(p.board), hand, zone(p.graveyard), zone(p.exile))
      }
    }
  }
}
