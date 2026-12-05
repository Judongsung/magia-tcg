import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { developOpponentDecks } from '../scripts/development/opponentDecks.node.ts'
import { developStartingDecks } from '../scripts/development/startingDecks.node.ts'
import { ADVENTURE_STARTING_DECK_ENDPOINT, OPPONENT_DECK_ENDPOINT, OPPONENT_UPDATE } from '../src/constants/development.ts'
import { MINIMUM_ADVENTURE_DECK_SIZE } from '../src/game/decks/rules.ts'

test('개발 서버는 상대 덱과 사용처를 별도 파일에 저장하고 충돌과 외부 요청을 거절한다', async context => {
  const root = mkdtempSync(join(tmpdir(), 'magia-opponents-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))

  function write(path, value) {
    writeFileSync(join(root, 'src/data', path), JSON.stringify(value))
  }

  for (const path of ['adventure/opponent-decks', 'decks/roles', 'decks/official', 'decks/opponents/hellfire', 'cards', 'heroes']) {
    mkdirSync(join(root, 'src/data', path), { recursive: true })
  }

  const cards = Array.from({ length: 15 }, (_, index) => ({ cardId: 'card-' + index, count: 2 }))
  const deck = { id: 'test-hellfire', heroId: 'hero-joshua', faction: 'principia', cards, systemOpponent: true, difficulty: 'hellfire' }
  const rolesPath = 'decks/roles/opponents.json'
  const deckPath = 'decks/opponents/hellfire/test-hellfire.json'
  const localeDirectory = join(root, 'src/locales/ko')
  const localePath = join(localeDirectory, 'decks.json')
  const playstyle = '개발자 도구에서 추가한 상대 덱입니다.'
  const previousCopy = { [deck.id]: { name: '기존 덱', playstyle: '기존 설명', archetypeTags: ['전개'], heroName: '조슈아' } }
  const initialRoles = {
    adventure: { firstBattle: deck.id, secondBattle: deck.id, elite: deck.id, boss: deck.id },
    freeBattle: [deck.id],
  }

  write(deckPath, deck)
  const playerPreset = { ...deck, id: 'deck-empire', systemOpponent: false, difficulty: 'easy' }
  const npcPreset = { ...playerPreset, id: 'npc-empire', systemOpponent: true, playerPresetId: playerPreset.id }

  write('decks/official/deck-empire.json', playerPreset)
  write('decks/opponents/npc-empire.json', npcPreset)
  write('heroes/hero-natalia.json', { id: 'hero-natalia', faction: 'tower', opponentOnly: true })
  write('adventure/opponent-decks/elite.json', { ...deck, id: 'test-elite', cards: cards.slice(0, 5), systemOpponent: false })
  write(rolesPath, initialRoles)
  mkdirSync(localeDirectory, { recursive: true })
  writeFileSync(localePath, JSON.stringify(previousCopy))
  writeFileSync(join(localeDirectory, 'development.json'), JSON.stringify({ opponentDeckPlaystyle: playstyle }))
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

  const renamed = { ...update, revision: workspace.revision, name: ' 변경된 상대 덱 ' }
  const renamedCopy = { [deck.id]: { ...previousCopy[deck.id], name: renamed.name.trim() } }

  assert.equal((await send({ ...renamed, name: '  ' })).status, 400)
  const renameResult = await send(renamed)
  assert.equal(renameResult.status, 200)
  const afterRename = await renameResult.json()

  assert.equal(afterRename.deckNames[deck.id], renamed.name.trim())
  assert.deepEqual(JSON.parse(readFileSync(localePath, 'utf8')), renamedCopy)
  assert.deepEqual(read(rolesPath), before.roles)
  assert.deepEqual(read(deckPath), { ...deck, cards: editedCards })
  assert.equal((await send(renamed)).status, 409)

  const roles = { ...before.roles, adventure: { ...before.roles.adventure, elite: 'test-elite' }, adventureDifficulty: { elite: 'normal' } }
  const assign = { type: OPPONENT_UPDATE.ROLES, revision: afterRename.revision, roles }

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

  const refreshed = await (await fetch(url)).json()
  const create = {
    type: OPPONENT_UPDATE.CREATE, revision: refreshed.revision, deckId: 'npc-natalia-test', heroId: 'hero-natalia',
    name: ' 나탈리아의 덱 ', cards, difficulty: 'hard',
  }

  assert.equal((await send({ ...create, heroId: 'hero-missing' })).status, 400)
  assert.equal((await send({ ...create, deckId: 'npc-../invalid' })).status, 400)
  assert.equal((await send({ ...create, cards: [] })).status, 400)
  assert.deepEqual(JSON.parse(readFileSync(localePath, 'utf8')), renamedCopy)

  const created = await send(create)
  assert.equal(created.status, 200)
  const next = await created.json()
  const createdDeck = { id: create.deckId, heroId: create.heroId, faction: 'tower', cards, difficulty: create.difficulty }

  assert.deepEqual(read(`adventure/opponent-decks/${create.deckId}.json`), createdDeck)
  assert.deepEqual(next.decks.find(deck => deck.id === create.deckId), createdDeck)
  assert.equal(next.deckNames[create.deckId], '나탈리아의 덱')
  assert.deepEqual(next.roles, refreshed.roles)
  assert.deepEqual(JSON.parse(readFileSync(localePath, 'utf8')), {
    ...renamedCopy, [create.deckId]: { name: '나탈리아의 덱', playstyle, archetypeTags: [] },
  })
  assert.equal((await send(create)).status, 409)
  assert.equal((await send({ ...create, revision: next.revision })).status, 400)

  const assigned = { ...next.roles, adventure: { ...next.roles.adventure, elite: create.deckId },
    freeBattle: [...next.roles.freeBattle, create.deckId] }

  assert.equal((await send({ type: OPPONENT_UPDATE.ROLES, revision: next.revision, roles: assigned })).status, 200)
  assert.deepEqual(read(rolesPath), assigned)
})

test('모험 시작 덱은 NPC 영웅도 추가할 수 있고 영웅별 JSON에 저장된다', async context => {
  const root = mkdtempSync(join(tmpdir(), 'magia-adventure-starting-decks-'))
  const deckDirectory = join(root, 'src/data/adventure/starting-decks')
  const heroes = join(root, 'src/data/heroes')
  const cardDirectory = join(root, 'src/data/cards')
  const heroId = 'hero-natalia'
  const cardId = 'tower-warder'
  const cards = [{ cardId, count: MINIMUM_ADVENTURE_DECK_SIZE }]
  const preset = { heroId, cards }
  let handle

  context.after(() => rmSync(root, { recursive: true, force: true }))
  for (const directory of [deckDirectory, heroes, cardDirectory]) mkdirSync(directory, { recursive: true })
  writeFileSync(join(heroes, heroId + '.json'), JSON.stringify({ id: heroId, faction: 'tower', opponentOnly: true }))
  writeFileSync(join(cardDirectory, cardId + '.json'), JSON.stringify({ id: cardId, faction: 'tower', type: 'unit', tags: [] }))
  developStartingDecks().configureServer({
    config: { root, server: {}, logger: console },
    middlewares: { use(route, middleware) { assert.equal(route, ADVENTURE_STARTING_DECK_ENDPOINT); handle = middleware } },
  })
  const server = createServer(handle)

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))

  const origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + ADVENTURE_STARTING_DECK_ENDPOINT
  const send = payload => fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(payload),
  })
  const before = await (await fetch(url)).json()
  const update = { ...preset, revision: before.revision }

  assert.deepEqual(before.decks, [])
  assert.equal((await send({ ...update, cards: [] })).status, 400)
  assert.equal((await send({ ...update, heroId: 'hero-missing' })).status, 400)
  const saved = await send(update)

  assert.equal(saved.status, 200)
  assert.deepEqual((await saved.json()).decks, [preset])
  assert.deepEqual(JSON.parse(readFileSync(join(deckDirectory, heroId + '.json'), 'utf8')), preset)
  assert.equal((await send(update)).status, 409)
})
