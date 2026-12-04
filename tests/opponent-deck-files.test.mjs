import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { developOpponentDecks } from '../scripts/development/opponentDecks.node.ts'
import { OPPONENT_DECK_ENDPOINT, OPPONENT_UPDATE } from '../src/constants/development.ts'

test('개발 서버는 상대 덱과 사용처를 별도 파일에 저장하고 충돌과 외부 요청을 거절한다', async context => {
  const root = mkdtempSync(join(tmpdir(), 'magia-opponents-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))

  function write(path, value) {
    writeFileSync(join(root, 'src/data', path), JSON.stringify(value))
  }

  for (const path of ['adventure/opponent-decks', 'decks/roles', 'decks/official', 'decks/opponents/hellfire', 'cards']) {
    mkdirSync(join(root, 'src/data', path), { recursive: true })
  }

  const cards = Array.from({ length: 15 }, (_, index) => ({ cardId: 'card-' + index, count: 2 }))
  const deck = { id: 'test-hellfire', heroId: 'hero-joshua', faction: 'principia', cards, systemOpponent: true, difficulty: 'hellfire' }
  const rolesPath = 'decks/roles/opponents.json'
  const deckPath = 'decks/opponents/hellfire/test-hellfire.json'
  const initialRoles = {
    adventure: { firstBattle: deck.id, secondBattle: deck.id, elite: deck.id, boss: deck.id },
    freeBattle: [deck.id],
  }

  write(deckPath, deck)
  const playerPreset = { ...deck, id: 'deck-empire', systemOpponent: false, difficulty: 'easy' }
  const npcPreset = { ...playerPreset, id: 'npc-empire', systemOpponent: true, playerPresetId: playerPreset.id }

  write('decks/official/deck-empire.json', playerPreset)
  write('decks/opponents/npc-empire.json', npcPreset)
  write('adventure/opponent-decks/elite.json', { ...deck, id: 'test-elite', cards: cards.slice(0, 5), systemOpponent: false })
  write(rolesPath, initialRoles)
  for (const { cardId } of cards) write('cards/' + cardId + '.json', { id: cardId, faction: 'principia', type: 'unit', tags: [] })
  write('cards/tower-virgil.json', { id: 'tower-virgil', faction: 'tower', type: 'unit', tags: ['unique', 'lead'] })

  const plugin = developOpponentDecks()
  let handle
  plugin.configureServer({
    config: { root, server: {}, logger: console },
    middlewares: { use(route, middleware) { assert.equal(route, OPPONENT_DECK_ENDPOINT); handle = middleware } },
  })
  const server = createServer(handle)

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))

  const origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + OPPONENT_DECK_ENDPOINT
  const send = (payload, requestOrigin = origin) => fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: requestOrigin }, body: JSON.stringify(payload),
  })
  const read = path => JSON.parse(readFileSync(join(root, 'src/data', path), 'utf8'))
  const before = await (await fetch(url)).json()
  const editedCards = [...cards.slice(1), { ...cards[0], count: 1 }, { cardId: 'tower-virgil', count: 1 }]
  const update = { type: OPPONENT_UPDATE.CARDS, revision: before.revision, deckId: deck.id, cards: editedCards }

  assert.equal((await send(update, 'http://192.0.2.1')).status, 403)
  assert.equal((await send({ ...update, deckId: 'deck-empire' })).status, 400)
  assert.equal((await send({ ...update, cards: cards.slice(1) })).status, 400)

  const saved = await send(update)
  assert.equal(saved.status, 200)
  const workspace = await saved.json()

  assert.deepEqual(read(deckPath), { ...deck, cards: editedCards })
  assert.deepEqual(read(rolesPath), before.roles)
  assert.equal((await send(update)).status, 409)

  const roles = { ...before.roles, adventure: { ...before.roles.adventure, elite: 'test-elite' }, adventureDifficulty: { elite: 'normal' } }
  const assign = { type: OPPONENT_UPDATE.ROLES, revision: workspace.revision, roles }

  assert.equal((await send({ ...assign, roles: { ...roles, freeBattle: [] } })).status, 400)
  assert.equal((await send({ ...assign, roles: { ...roles, adventureDifficulty: { elite: 'invalid' } } })).status, 400)
  assert.equal((await send(assign)).status, 200)
  assert.deepEqual(read(rolesPath), roles)
  assert.deepEqual(read(deckPath), { ...deck, cards: editedCards })
  const latest = await (await fetch(url)).json()
  const regular = { ...update, revision: latest.revision, deckId: npcPreset.id, difficulty: 'hard' }

  assert.equal((await send({ ...regular, difficulty: 'invalid' })).status, 400)
  assert.equal((await send(regular)).status, 200)
  assert.deepEqual(read('decks/opponents/npc-empire.json'), { ...npcPreset, cards: editedCards, difficulty: 'hard' })
  assert.deepEqual(read('decks/official/deck-empire.json'), playerPreset)
})
