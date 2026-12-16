import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { officialCardsById } from '../../../src/catalog/cards/index.ts'
import { BATTLE_FIELD, BATTLE_PHASE } from '../../../src/constants/battle/rules.ts'
import { BATTLE_EVENT } from '../../../src/constants/battle/events.ts'
import { TRIGGER } from '../../../src/constants/cards/effects.ts'
import { battleActionGroups } from '../../../src/game/battle/actions.ts'
import { conditionsMet } from '../../../src/game/battle/resolution/conditions.ts'
import type { ReplayObserver } from '../../ai-simulation/matches/match.ts'
import { replayMatch } from '../../ai-simulation/matches/match.ts'
import { readRun, recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { MANIFEST } from '../policy/decisions.ts'
import type { Member } from './pool.ts'
import { SCHEDULE_FILE } from './schedule.ts'

export function cardCounters() {
  return { decks: 0, included: 0, seen: 0, playable: 0, played: 0, opportunities: 0, uses: 0,
    conditionalOpportunities: 0, conditionMet: 0, conditionalUses: 0, events: {} as Record<string, number> }
}

type Counters = ReturnType<typeof cardCounters>

export function exposureObserver(cards: Map<string, Counters>): ReplayObserver {
  const seen = new Set<string>()
  const playable = new Set<string>()
  const played = new Set<string>()

  function count(id: string) {
    if (!cards.has(id)) cards.set(id, cardCounters())

    return cards.get(id)!
  }

  // One opportunity per card definition per ordinary decision. Alternative slots,
  // targets, duplicate copies and mandatory follow-up choices cannot multiply it.
  return (state, { owner, action }, after) => {
    for (const event of after.history.slice(state.history.length)) {
      if (event.kind === BATTLE_EVENT.PLAY) {
        const row = count(event.cardId)
        row.uses++
        if (!played.has(event.cardId)) row.played++
        played.add(event.cardId)
      }
      if (event.source && officialCardsById.has(event.source.id)) {
        const events = count(event.source.id).events
        events[event.kind] = (events[event.kind] ?? 0) + 1
      }
    }
    if (state.phase !== BATTLE_PHASE.PLAYING || state.pendingChoice || state.pendingSummon) return

    const hand = state.players[owner].hand
    const available = new Set<string>()
    const chosen = BATTLE_FIELD.INSTANCE_ID in action ? hand.find(entry => entry.instanceId === action.instanceId)?.cardId : undefined

    for (const entry of hand) {
      if (!seen.has(entry.cardId)) count(entry.cardId).seen++
      seen.add(entry.cardId)
    }
    for (const { actions } of battleActionGroups(state, owner)) {
      const candidate = actions[0]
      if (!candidate || !(BATTLE_FIELD.INSTANCE_ID in candidate)) continue

      const entry = hand.find(item => item.instanceId === candidate.instanceId)
      if (entry) available.add(entry.cardId)
    }
    for (const id of available) {
      const row = count(id)
      const conditions = officialCardsById.get(id)?.effects.filter(effect => effect.trigger === TRIGGER.PLAY && effect.conditions?.length)

      if (!playable.has(id)) row.playable++
      playable.add(id)
      row.opportunities++
      if (!conditions?.length) continue
      row.conditionalOpportunities++
      if (conditions.some(effect => conditionsMet(state, owner, effect.conditions))) {
        row.conditionMet++
        if (chosen === id) row.conditionalUses++
      }
    }
  }
}

function sourceDecks(directory: string, generated: boolean) {
  if (generated) {
    const { pool }: { pool: Member[] } = JSON.parse(readFileSync(join(directory, SCHEDULE_FILE), 'utf8'))

    return pool.map(member => member.deck)
  }
  const run = readRun(directory)
  assert.ok(!run.catalog)

  return run.decks
}

export async function auditExposure(folder: string) {
  const manifest = JSON.parse(readFileSync(join(folder, MANIFEST), 'utf8'))
  const sources = manifest.arm ? [{ directory: folder }] : manifest.sources
  const cards = new Map<string, Counters>()
  const deckCards = new Map<string, string[]>()
  const hashes = new Set<string>()

  for (const { directory } of sources) {
    const decks = sourceDecks(directory, Boolean(manifest.arm))
    for await (const { match, actions } of recordedGames(directory)) {
      if (splitForSeed(match.seed) !== TRAINING_SPLIT.TRAIN) continue
      assert.ok(match.result && match.stateHash && !match.error && !hashes.has(match.stateHash))
      const [left, right] = match.deckIds.map(id => decks.find(deck => deck.id === id))
      assert.ok(left && right)
      for (const deck of [left, right]) {
        const ids = deck.cards.map(entry => entry.cardId)
        if (deckCards.has(deck.id)) assert.deepEqual(deckCards.get(deck.id), ids)
        else deckCards.set(deck.id, ids)
      }
      for (const id of new Set([...left.cards, ...right.cards].map(entry => entry.cardId))) {
        if (!cards.has(id)) cards.set(id, cardCounters())
        cards.get(id)!.included++
      }
      replayMatch([left, right], match, actions, false, exposureObserver(cards))
      hashes.add(match.stateHash)
    }
    console.log('Replayed', hashes.size)
  }
  assert.equal(hashes.size, manifest.splits.train.games)
  for (const ids of deckCards.values()) for (const id of ids) cards.get(id)!.decks++

  return { games: hashes.size, decks: Object.fromEntries(deckCards), cards: Object.fromEntries(cards) }
}

if (import.meta.main) {
  const [folder, output] = process.argv.slice(2)
  if (!folder || !output) throw new Error('Expected a verified dataset directory and a report path')

  writeFileSync(output, JSON.stringify(await auditExposure(folder), null, 2) + '\n')
}
