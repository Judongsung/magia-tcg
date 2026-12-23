import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { officialCards, officialCardsById } from '../../../src/catalog/cards/index.ts'
import { TRAINING_SPLIT } from '../../../src/constants/ai/learning.ts'
import { BATTLE_ACTION, HERO_TARGET, PLAYER_INDICES } from '../../../src/constants/battle/rules.ts'
import { attackActions } from '../../../src/game/battle/combat/combat.ts'
import { canBuildWith, isCompleteDeck } from '../../../src/game/decks/rules.ts'
import { catalogHash } from '../../../src/storage/battle/human.ts'
import { replayMatch, type ReplayObserver } from '../../ai-simulation/matches/match.ts'
import { recordedGames } from '../../ai-simulation/results/logs.ts'
import { splitForSeed } from '../extract.ts'
import { cardCounters, exposureObserver } from './exposure.ts'
import { deckKey, heroChoices } from './mutations.ts'
import { composition } from './pool.ts'
import { SCHEDULE_FILE } from './schedule.ts'
import { COVERAGE_GAMES, COVERAGE_RANGES, COVERAGE_TIER as T, coverageParents, HOLDOUT_GAMES, type CoveragePlan } from './coverage.ts'

type Counts = Record<string, number>
const increment = (counts: Counts, key: string) => { counts[key] = (counts[key] ?? 0) + 1 }
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

export function auditPlans(plans: Record<string, CoveragePlan>, exclusions: { seeds: number[]; compositions: string[] }) {
  const parents = new Map(coverageParents().map(deck => [deck.id, deck]))
  const used = new Set([...exclusions.compositions, ...Array.from(parents.values(), composition)])
  const seeds = new Set(exclusions.seeds)
  const counts: Record<string, Counts> = {}

  for (const split of Object.values(TRAINING_SPLIT)) {
    const { pool, schedule } = plans[split]
    const members = new Map(pool.map(member => [member.deck.id, member]))
    const changes = new Map<string, number>()
    const played = new Set<string>()
    const totals: Counts = {}
    assert.equal(members.size, pool.length)
    assert.equal(new Set(pool.map(({ deck }) => deckKey(deck))).size, pool.length)
    for (const { deck, parent } of pool) {
      const base = parents.get(parent ?? deck.id)
      assert.ok(base && base.faction === deck.faction && base.difficulty === deck.difficulty)
      assert.ok(isCompleteDeck(deck.cards, deck.faction, officialCardsById))
      assert.ok(deck.heroId === base.heroId || heroChoices(base, true).some(h => h.id === deck.heroId))
      const old = new Map(base.cards.map(c => [c.cardId, c.count]))
      const n = deck.cards.reduce((sum, c) => sum + Math.max(0, c.count - (old.get(c.cardId) ?? 0)), 0)
      if (!parent) assert.equal(deckKey(deck), deckKey(base))
      if (n) {
        const signature = composition(deck)
        assert.ok(!used.has(signature), 'Repeated card composition: ' + deck.id)
        used.add(signature)
      } else {
        assert.equal(split, TRAINING_SPLIT.TRAIN)
        if (parent) assert.notEqual(deck.heroId, base.heroId)
      }
      changes.set(deck.id, n)
    }
    for (const { seed, deckIds, tier, split: actual } of schedule) {
      assert.equal(actual, split)
      assert.equal(splitForSeed(seed), split)
      assert.ok(!seeds.has(seed), 'Repeated seed: ' + seed)
      seeds.add(seed)
      assert.equal(new Set(deckIds).size, PLAYER_INDICES.length)
      for (const id of deckIds) {
        const n = changes.get(id)
        assert.ok(n !== undefined)
        const observed = n === 0 ? (members.get(id)?.parent ? T.HERO : T.ORIGINAL)
          : Object.entries(COVERAGE_RANGES).find(([, [min, max]]) => min <= n && n <= max)?.[0]
        assert.equal(tier, observed)
        played.add(id)
      }
      totals[tier] = (totals[tier] ?? 0) + PLAYER_INDICES.length
    }
    assert.equal(played.size, pool.length, 'Unused ' + split + ' decks')
    counts[split] = totals
  }

  return counts
}

function attacks() {
  return { hero: 0, minion: 0, either: 0, choseHero: 0, solo: 0, soloHero: 0 }
}

function observeAttack(stats: ReturnType<typeof attacks>, state: Parameters<ReplayObserver>[0],
  { action, owner }: Parameters<ReplayObserver>[1]) {
  if (action.type !== BATTLE_ACTION.ATTACK) return
  const hero = action.target === HERO_TARGET
  if (hero) stats.hero++
  else stats.minion++
  const targets = attackActions(state, owner).flatMap(move =>
    move.type === BATTLE_ACTION.ATTACK && move.attackerId === action.attackerId ? [move.target] : [])
  if (!targets.includes(HERO_TARGET) || targets.length < 2) return
  stats.either++
  if (hero) stats.choseHero++
  if (state.players[owner].board.filter(Boolean).length === 1) {
    stats.solo++
    if (hero) stats.soloHero++
  }
}

export async function auditCoverage(root: string, exclusions: { seeds: number[]; compositions: string[] }) {
  const folder = join(root, 'recordings')
  const plan = read(join(folder, SCHEDULE_FILE))
  assert.equal(plan.catalog, await catalogHash())
  const plans = { train: plan, validation: read(join(root, 'validation.json')), test: read(join(root, 'test.json')) }
  const planned = auditPlans(plans, exclusions)
  assert.deepEqual(planned.train, COVERAGE_GAMES)
  for (const [split, expected] of Object.entries(HOLDOUT_GAMES)) {
    assert.equal(Object.values(planned[split]).reduce((total, n) => total + n, 0), expected)
  }
  const { pool, schedule }: CoveragePlan = plan
  const members = new Map(pool.map(member => [member.deck.id, member]))
  const cards = new Map<string, ReturnType<typeof cardCounters>>()
  const tiers: Counts = {}, heroes: Counts = {}, decks: Counts = {}, families: Counts = {}
  const targets: Record<string, ReturnType<typeof attacks>> = {}
  const hashes = new Set<string>()
  for (const { deck } of pool) {
    for (const { cardId } of deck.cards) {
      if (!cards.has(cardId)) cards.set(cardId, cardCounters())
      cards.get(cardId)!.decks++
    }
  }
  for await (const { match, actions } of recordedGames(folder)) {
    const pair = schedule[Math.floor(hashes.size / PLAYER_INDICES.length)]
    assert.ok(pair && match.stateHash && !hashes.has(match.stateHash) && !match.error && match.result)
    assert.equal(match.matchId, hashes.size + 1)
    assert.equal(match.startingPlayer, hashes.size % PLAYER_INDICES.length)
    assert.equal(match.seed, pair.seed)
    assert.deepEqual(match.deckIds, pair.deckIds)
    hashes.add(match.stateHash)
    increment(tiers, pair.tier)
    const participants = match.deckIds.map(id => members.get(id)!)
    const included = new Set<string>()
    const stats = participants.map(({ deck, parent }) => {
      increment(decks, deck.id)
      increment(heroes, deck.heroId)
      increment(families, parent ?? deck.id)
      for (const card of deck.cards) included.add(card.cardId)

      return targets[parent ?? deck.id] ??= attacks()
    })
    for (const id of included) cards.get(id)!.included++
    const observe = exposureObserver(cards)
    replayMatch([participants[0].deck, participants[1].deck], match, actions, false, (s, entry, next) => {
      observe(s, entry, next)
      observeAttack(stats[entry.owner], s, entry)
    })
  }
  assert.deepEqual(tiers, planned.train)
  assert.equal(Object.keys(decks).length, pool.length)
  const parents = coverageParents()
  const missing = officialCards.filter(card => !cards.get(card.id)?.included && parents.some(p => canBuildWith(card, p.faction)))
  for (const parent of parents) assert.ok(decks[parent.id], 'Missing original deck ' + parent.id)

  return { games: hashes.size, planned, tiers, families, decks, heroes, targets,
    absent: missing.map(card => card.id), cards: Object.fromEntries(cards) }
}

if (import.meta.main) {
  const [root, file] = process.argv.slice(2)
  if (!root || !file) throw new Error('Expected a coverage run and exclusion file')
  const report = await auditCoverage(root, read(file))
  writeFileSync(join(root, 'coverage.json'), JSON.stringify(report, null, 2))
  console.log('Verified', report.games, 'games,', Object.keys(report.decks).length, 'decks, absent:', report.absent)
}
