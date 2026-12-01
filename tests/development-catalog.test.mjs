import assert from 'node:assert/strict'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { developCatalog } from '../scripts/development/catalog.node.ts'
import { DEVELOPMENT_CATALOG_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_UPDATE, OFFICIAL_CARD_ID_PREFIX } from '../src/constants/development.ts'
import { officialCatalogId, parseCatalogSource, reidentifyCatalogSource } from '../src/data/developmentCatalog.ts'

test('공식 카드로 저장할 때 파일용 ID와 카드 참조만 바뀐다', () => {
  const oldId = 'workshop-draft'
  const definition = { id: oldId, faction: 'empire', type: 'spell', cost: 1, tags: [oldId], effects: [{
    type: 'searchCard', cardIds: [oldId, 'neutral-draw'], filter: { excludeCardId: oldId }, oncePerGameKey: oldId,
  }] }
  const copy = { name: '공식 카드', text: oldId }
  const prefix = OFFICIAL_CARD_ID_PREFIX[definition.faction]
  const id = officialCatalogId(prefix, 'example-card')
  const source = parseCatalogSource(DEVELOPMENT_UPDATE.CARD, definition, copy)

  assert.equal(id, 'emp-example-card')
  assert.equal(officialCatalogId(prefix, 'Example Card'), undefined)
  assert.equal(officialCatalogId(prefix, '../example'), undefined)
  assert.ok(source)

  const published = reidentifyCatalogSource(source, id)

  assert.equal(published.definition.id, id)
  assert.deepEqual(published.definition.effects[0], {
    ...definition.effects[0], cardIds: [id, 'neutral-draw'], filter: { excludeCardId: id },
  })
  assert.deepEqual(published.definition.tags, [oldId])
  assert.deepEqual(published.copy, copy)
  assert.equal(source.definition.id, oldId)
})

test('개발자 도구는 공식 데이터, 번역, 일러스트를 저장하고 백업하며 이전 편집본과 충돌을 구분한다', async context => {
  const root = mkdtempSync(join(tmpdir(), 'magia-development-catalog-'))
  const cityPath = 'src/data/cards/principia/principia-irrational-city.json'
  const localePath = 'src/locales/ko/cards/principia.json'
  const imagePath = 'public/assets/cards/principia-irrational-city.webp'
  const rolesPath = 'src/data/decks/roles/opponents.json'
  const heroPath = 'src/data/heroes/hero-joshua.json'
  const heroLocalePath = 'src/locales/ko/heroes.json'
  const backupRoot = join(root, 'temp/development-backups')
  const plugin = developCatalog()
  const errors = []
  let handle

  context.after(() => rmSync(root, { recursive: true, force: true }))
  for (const path of [cityPath, localePath, imagePath, rolesPath, heroPath, heroLocalePath, 'src/locales/ko/keywords.json']) {
    mkdirSync(join(root, dirname(path)), { recursive: true })
    copyFileSync(path, join(root, path))
  }
  plugin.configureServer({
    config: { root, server: {}, logger: { error(_message, options) { errors.push(options.error) } } },
    middlewares: { use(route, middleware) { assert.equal(route, DEVELOPMENT_CATALOG_ENDPOINT); handle = middleware } },
  })

  const server = createServer(handle)

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  context.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))

  const origin = 'http://127.0.0.1:' + server.address().port
  const url = origin + DEVELOPMENT_CATALOG_ENDPOINT
  const send = (payload, requestOrigin = origin) => fetch(url, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: requestOrigin }, body: JSON.stringify(payload),
  })
  const read = path => JSON.parse(readFileSync(join(root, path), 'utf8'))
  const initial = await (await fetch(url)).json()
  const [city] = initial.cards
  const [joshua] = initial.heroes

  assert.equal((await send({ type: DEVELOPMENT_UPDATE.BACKUP })).status, 500)
  assert.deepEqual(readdirSync(backupRoot), [])
  assert.equal(errors[0]?.code, 'ENOENT')

  mkdirSync(join(root, 'public/assets/heroes'), { recursive: true })

  const backup = await (await send({ type: DEVELOPMENT_UPDATE.BACKUP })).json()

  assert.deepEqual(read(join(backup.path, cityPath)), city.definition)
  assert.deepEqual(read(join(backup.path, rolesPath)), read(rolesPath))
  assert.ok(existsSync(join(root, backup.path, imagePath)))

  const edited = { ...city, definition: { ...city.definition, cost: 7 } }
  const malformed = { ...edited, definition: { ...edited.definition, type: 'project' } }

  assert.equal((await send(edited, 'http://192.0.2.1')).status, 403)
  assert.equal(parseCatalogSource(malformed.type, malformed.definition, malformed.copy), undefined)
  assert.equal((await send(malformed)).status, 400)
  assert.equal((await send({ ...edited, copy: { ...edited.copy, text: '{effects.missing.amount}' } })).status, 400)
  assert.equal((await send(edited)).status, 200)
  assert.equal((await send(edited)).status, 409)
  assert.deepEqual(read(cityPath), edited.definition)
  assert.deepEqual(read(localePath)[city.definition.id], city.copy)
  assert.equal(read(join(backup.path, cityPath)).cost, 8)

  const newCard = { ...city, definition: { ...city.definition, id: 'principia-development-test' }, revision: null }

  assert.equal((await send({ ...newCard, definition: { ...newCard.definition, id: 'tower-development-test' } })).status, 400)
  assert.equal((await send(newCard)).status, 200)
  assert.deepEqual(read('src/data/cards/principia/principia-development-test.json'), newCard.definition)
  assert.deepEqual(read(localePath)[newCard.definition.id], newCard.copy)

  const hero = { ...joshua, definition: { ...joshua.definition, id: 'hero-development-test',
    portraitUrl: 'data:image/webp;base64,' + readFileSync(join(root, imagePath)).toString('base64') }, revision: null }

  assert.equal(parseCatalogSource(hero.type, { ...hero.definition, maxHealth: 0 }, hero.copy), undefined)
  assert.equal((await send({ ...hero, definition: { ...hero.definition, id: 'development-test' } })).status, 400)
  assert.equal((await send({ ...hero, definition: { ...hero.definition, opponentOnly: false } })).status, 400)
  assert.equal((await send(hero)).status, 200)

  const duplicate = await send(hero)

  assert.equal(duplicate.status, 409)
  assert.equal((await duplicate.json()).error, DEVELOPMENT_ERROR.DUPLICATE_ID)

  const storedHero = read('src/data/heroes/hero-development-test.json')

  assert.deepEqual(storedHero.power, joshua.definition.power)
  assert.ok(existsSync(join(root, 'public', storedHero.portraitUrl)))
  assert.deepEqual(read(heroLocalePath)[hero.definition.id], hero.copy)

  const starterPath = 'src/data/adventure/starting-decks/hero-development-test.json'

  mkdirSync(join(root, dirname(starterPath)), { recursive: true })
  writeFileSync(join(root, starterPath), JSON.stringify({ heroId: hero.definition.id, cards: [] }))

  const fresh = await (await fetch(url)).json()
  const published = fresh.heroes.find(entry => entry.definition.id === hero.definition.id)

  assert.equal((await send({ ...published, definition: { ...published.definition, opponentOnly: false } })).status, 200)
})
