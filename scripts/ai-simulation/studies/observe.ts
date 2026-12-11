import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decks } from '../../../src/catalog/decks/index.ts'
import { adventureOpponentDecks } from '../../../src/catalog/decks/opponents.ts'
import { findHero } from '../../../src/game/heroes/registry.ts'
import { estimateDeck } from '../../../src/game/ai/deckEstimate.ts'
import { observeDeck, type DeckClue } from '../../../src/game/ai/deckObservation.ts'
import { opponent } from '../../../src/game/battle/players.ts'
import { battleCards } from '../../../src/game/battle/cards/cardCatalog.ts'
import type { PlayerIndex } from '../../../src/game/battle/types.ts'
import { verifyLog } from '../results/logs.ts'

const presets = [...new Map([...adventureOpponentDecks, ...decks].map(deck => [deck.id, deck])).values()]

export async function reportDeckEstimates(directory: string, matchId: number, viewer: PlayerIndex) {
  const side = opponent(viewer)
  const timeline: { step: number; turn: number; clues: DeckClue[]; estimate: ReturnType<typeof estimateDeck> }[] = []
  let observation: ReturnType<typeof observeDeck> | undefined
  let heroId: string | undefined

  // Snapshot decks are used by the replay engine only. Rank against the full reference catalog.
  const match = await verifyLog(directory, matchId, false, (before, entry, after) => {
    const player = before.players[side]
    const hero = findHero(player.heroId)

    if (!hero) throw new Error(`Unknown public hero: ${player.heroId}`)
    if (!observation) {
      heroId = hero.id
      observation = observeDeck(player, side, battleCards(before))
      timeline.push({ step: 0, turn: before.turn, clues: [], estimate: estimateDeck(hero.id, hero.faction, [], presets) })
    }
    const events = after.history.slice(before.history.length)

    if (!observation.record(entry.owner, entry.action, events)) return

    const clues = observation.clues()

    timeline.push({ step: entry.step, turn: entry.turn, clues, estimate: estimateDeck(hero.id, hero.faction, clues, presets) })
  })

  const path = join(directory, `deck-estimate-${matchId}-p${viewer}.json`)

  writeFileSync(path, JSON.stringify({ matchId, viewer, heroId, completed: match.result !== null, timeline }, null, 2) + '\n')
  console.log(`경기 ${matchId} · 플레이어 ${viewer} 시점 · 상대 덱 추정 기록: ${path}`)
}
