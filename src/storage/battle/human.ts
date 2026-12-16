import { DEVELOPMENT_HTTP, HUMAN_BATTLE_ENDPOINT, HUMAN_BATTLE_VERSION } from '../../constants/development.ts'
import { BATTLE_ACTION, PLAYER_INDEX } from '../../constants/battle/rules.ts'
import { officialCards } from '../../catalog/cards/index.ts'
import { officialHeroes, officialHeroesById } from '../../catalog/heroes/index.ts'
import { findHero } from '../../game/heroes/registry.ts'
import type { BattleAction, BattleResult, BattleState, PlayerIndex } from '../../game/battle/types.ts'
import type { HeroDefinition } from '../../game/heroes/definition.ts'
import type { DeckDifficulty } from '../../constants/decks.ts'
import type { BattleHistoryContext } from './history.ts'

export interface RecordedInput {
  owner: PlayerIndex
  turn: number
  action: BattleAction
}

export interface HumanBattle {
  version: typeof HUMAN_BATTLE_VERSION
  context: BattleHistoryContext
  difficulty?: DeckDifficulty
  player: PlayerIndex
  catalogHash: string
  battleRulesHash: string
  customHeroes: HeroDefinition[]
  initial: BattleState
  inputs: RecordedInput[]
  result: BattleResult
  finalHash: string
}

// Object key order can differ between the Vite and Node catalog loaders.
async function digest(value: unknown) {
  const json = JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item

    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
  })
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))

  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

function heroRules({ id, faction, maxHealth, opponentOnly, power }: HeroDefinition) {
  return { id, faction, maxHealth, opponentOnly, power }
}

function cardRules({ artUrl: _url, artCrop: _crop, ...rules }: typeof officialCards[number]) {
  return rules
}

export function catalogHash() {
  return digest([officialCards.map(cardRules), officialHeroes.map(heroRules)])
}

// Include opening cards, generated cards, equipment and subjects in the event log.
// Record only identifiers here. Workshop definitions already travel with the replay.
export function battleRulesHash(initial: BattleState, final: BattleState) {
  const ids = new Set<string>()
  const heroes = new Set(initial.players.map(player => player.heroId))
  JSON.stringify([initial.players, initial.afterMulligan, final.players, final.history], (_, value) => {
    if (typeof value === 'string') ids.add(value)

    return value
  })

  return digest([officialCards.filter(card => ids.has(card.id)).map(cardRules),
    officialHeroes.filter(hero => heroes.has(hero.id)).map(heroRules)])
}

export function finalHash({ customCards: _cards, ...state }: BattleState) {
  return digest(state)
}

export function humanRecorder(initial: BattleState, context: BattleHistoryContext, difficulty?: DeckDifficulty) {
  const inputs: RecordedInput[] = []
  const customHeroes = [...new Set(initial.players.map(player => player.heroId))]
    .filter(id => !officialHeroesById.has(id)).map(id => heroRules(findHero(id)!))
  const catalog = catalogHash()
  let closed = false

  async function commit(batch: RecordedInput[], next: BattleState): Promise<HumanBattle | undefined> {
    if (closed) return
    inputs.push(...batch)
    if (!next.result) return
    closed = true
    if (batch.some(({ owner, action }) => owner === PLAYER_INDEX.OPPONENT && action.type === BATTLE_ACTION.SURRENDER)) return

    // The pre-mulligan snapshot includes both shuffled decks, opening hands, seed and encounter rules.
    return {
      version: HUMAN_BATTLE_VERSION, context, difficulty, player: PLAYER_INDEX.PLAYER,
      catalogHash: await catalog, battleRulesHash: await battleRulesHash(initial, next), customHeroes,
      initial: { ...initial, customCards: initial.customCards?.map(cardRules) },
      inputs, result: next.result, finalHash: await finalHash(next),
    }
  }

  return commit
}

export async function saveHumanBattle(record: HumanBattle) {
  const response = await fetch(HUMAN_BATTLE_ENDPOINT, {
    method: DEVELOPMENT_HTTP.UPDATE,
    headers: { 'Content-Type': DEVELOPMENT_HTTP.CONTENT_TYPE },
    body: JSON.stringify(record),
  })
  if (!response.ok) throw new Error('Human battle recording failed: HTTP ' + response.status)
}
