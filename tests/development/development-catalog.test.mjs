import assert from 'node:assert/strict'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { catalogAbilities, catalogCardDraft, catalogHeroDraft, applyCardDraft, applyHeroDraft } from '../../src/workshop/catalogAbilities.ts'
import { abilityPreview, descriptionPreview } from '../../src/workshop/effects/effectCopy.ts'
import { getGameText } from '../../src/locales/index.ts'
import { developCatalog } from '../../scripts/development/catalog.node.ts'
import { DEVELOPMENT_CATALOG_ENDPOINT, DEVELOPMENT_ERROR, DEVELOPMENT_UPDATE, OFFICIAL_CARD_ID_PREFIX } from '../../src/constants/development.ts'
import { officialCatalogId, parseCatalogSource, reidentifyCatalogSource } from '../../src/workshop/developmentCatalog.ts'

test('공식 카드로 저장할 때 파일용 ID와 카드 참조만 바뀐다', () => {
  const oldId = 'workshop-draft'
  const definition = { id: oldId, faction: 'empire', type: 'spell', cost: 1, tags: [oldId], effects: [{
    type: 'searchCard', fromZones: ['deck'], to: 'hand', cardIds: [oldId, 'neutral-draw'], filter: { excludeCardId: oldId }, oncePerGameKey: oldId,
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
  const artwork = Buffer.from('UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAcQEf0PRET/Aw==', 'base64') // 1×1 WebP
  const rolesPath = 'src/data/decks/roles/opponents.json'
  const heroPath = 'src/data/heroes/hero-joshua.json'
  const heroLocalePath = 'src/locales/ko/heroes.json'
  const backupRoot = join(root, 'temp/development-backups')
  const plugin = developCatalog()
  const errors = []
  let handle

  context.after(() => rmSync(root, { recursive: true, force: true }))
  for (const path of [cityPath, localePath, rolesPath, heroPath, heroLocalePath, 'src/locales/ko/keywords.json']) {
    mkdirSync(join(root, dirname(path)), { recursive: true })
    copyFileSync(path, join(root, path))
  }
  mkdirSync(join(root, dirname(imagePath)), { recursive: true })
  writeFileSync(join(root, imagePath), artwork)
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
  assert.deepEqual(readFileSync(join(root, backup.path, imagePath)), artwork)

  const edited = { ...city, definition: { ...city.definition, cost: 7 } }
  const malformed = { ...edited, definition: { ...edited.definition, type: 'project' } }

  assert.equal((await send(edited, 'http://192.0.2.1')).status, 403)
  assert.equal(parseCatalogSource(malformed.type, malformed.definition, malformed.copy), undefined)
  assert.equal((await send(malformed)).status, 400)
  const rule = { type: 'repeat', trigger: 'onPlay', amount: 1, effects: [
    { type: 'chooseOne', choiceId: 'pick', options: [{ id: 'hit', effects: [
      { type: 'damage', amount: 1, target: 'chosenEnemyUnit', targetKeey: 'enemy' },
    ] }] },
  ] }
  const typo = await send({ ...edited, definition: { ...edited.definition, effects: [rule] } })
  assert.equal(typo.status, 400)
  assert.equal((await typo.json()).detail, 'Unknown effect field: ' + city.definition.id + '.effects[0].effects[0].options[0].effects[0].targetKeey')
  assert.deepEqual(read(cityPath), city.definition)
  assert.equal((await send({ ...edited, copy: { ...edited.copy, text: '{effects.missing.amount}' } })).status, 400)
  assert.equal((await send(edited)).status, 200)
  assert.equal((await send(edited)).status, 409)
  assert.deepEqual(read(cityPath), edited.definition)
  assert.deepEqual(read(localePath)[city.definition.id], city.copy)
  assert.equal(read(join(backup.path, cityPath)).cost, 8)

  const cardPath = 'src/data/cards/empire/emp-desperate-resistance.json'
  const empireCopyPath = 'src/locales/ko/cards/empire.json'
  const resistance = JSON.parse(readFileSync(cardPath, 'utf8'))
  const copy = JSON.parse(readFileSync(empireCopyPath, 'utf8'))[resistance.id]
  const proposal = { type: DEVELOPMENT_UPDATE.CARD, definition: resistance, copy, revision: null }
  const reaction = { type: 'repeat', trigger: 'onPlay', amount: 2, effects: [{ type: 'draw', amount: 1 }] }
  const malformedRules = [
    { type: 'summon', trigger: 'onPlay', amount: 1 },
    { ...reaction, effects: [{ type: 'summon', amount: 1 }] },
    { ...reaction, effects: [] },
    { type: 'draw', trigger: 'onPlay', amount: 1, effects: reaction.effects },
  ]

  mkdirSync(join(root, dirname(cardPath)), { recursive: true })
  copyFileSync(empireCopyPath, join(root, empireCopyPath))
  for (const rule of malformedRules) {
    const invalid = { ...resistance, effects: [rule] }

    assert.equal(parseCatalogSource(proposal.type, invalid, copy), undefined)
    assert.equal((await send({ ...proposal, definition: invalid })).status, 400)
    assert.equal(existsSync(join(root, cardPath)), false)
  }
  assert.equal((await send(proposal)).status, 200)
  assert.deepEqual(read(cardPath), resistance)

  const newCard = { ...city, definition: { ...city.definition, id: 'principia-development-test' }, revision: null }

  assert.equal((await send({ ...newCard, definition: { ...newCard.definition, id: 'tower-development-test' } })).status, 400)
  assert.equal((await send(newCard)).status, 200)
  assert.deepEqual(read('src/data/cards/principia/principia-development-test.json'), newCard.definition)
  assert.deepEqual(read(localePath)[newCard.definition.id], newCard.copy)

  const hero = { ...joshua, definition: { ...joshua.definition, id: 'hero-development-test',
    portraitUrl: 'data:image/webp;base64,' + artwork.toString('base64') }, revision: null }

  assert.equal(parseCatalogSource(hero.type, { ...hero.definition, maxHealth: 0 }, hero.copy), undefined)
  const invalidHero = structuredClone(hero)
  invalidHero.definition.power.passive.effects = [{ type: 'damage', target: 'enemyHero', amount: 1,
    conditions: [{ type: 'unitCount', filter: { maxCoost: 3 } }] }]
  const rejectedHero = await send(invalidHero)
  assert.equal(rejectedHero.status, 400)
  assert.equal((await rejectedHero.json()).detail, 'Unknown effect field: hero-development-test.power.passive.effects[0].conditions[0].filter.maxCoost')
  assert.equal((await send({ ...hero, definition: { ...hero.definition, id: 'development-test' } })).status, 400)
  assert.equal((await send(hero)).status, 200)

  const duplicate = await send(hero)

  assert.equal(duplicate.status, 409)
  assert.equal((await duplicate.json()).error, DEVELOPMENT_ERROR.DUPLICATE_ID)

  const storedHero = read('src/data/heroes/hero-development-test.json')

  assert.deepEqual(storedHero.power, joshua.definition.power)
  assert.deepEqual(readFileSync(join(root, 'public', storedHero.portraitUrl)), artwork)
  assert.deepEqual(read(heroLocalePath)[hero.definition.id], hero.copy)

  const fresh = await (await fetch(url)).json()
  const published = fresh.heroes.find(entry => entry.definition.id === hero.definition.id)
  const starterPath = join(root, 'src/data/adventure/starting-decks/hero-development-test.json')

  assert.equal(existsSync(starterPath), false)
  assert.equal((await send({ ...published, definition: { ...published.definition, opponentOnly: false } })).status, 200)
  assert.equal(read('src/data/heroes/hero-development-test.json').opponentOnly, false)
  assert.equal(existsSync(starterPath), false)
})

function roundTrip(source, changes = {}) {
  return source.type === DEVELOPMENT_UPDATE.CARD
    ? applyCardDraft(source, { ...catalogCardDraft(source), ...changes }, String)
    : applyHeroDraft(source, { ...catalogHeroDraft(source), ...changes }, String)
}

test('공용 능력 편집기로 모든 공식 카드와 영웅을 열고 저장해도 정의와 번역이 보존된다', () => {
  const json = path => JSON.parse(readFileSync(path, 'utf8'))
  const cards = Object.assign({}, ...readdirSync('src/locales/ko/cards').filter(name => name.endsWith('.json'))
    .map(name => json(join('src/locales/ko/cards', name))))
  const heroes = json('src/locales/ko/heroes.json')
  const text = getGameText()

  for (const [type, directory, translations] of [
    [DEVELOPMENT_UPDATE.CARD, 'src/data/cards', cards], [DEVELOPMENT_UPDATE.HERO, 'src/data/heroes', heroes],
  ]) {
    for (const file of readdirSync(directory, { recursive: true }).filter(path => path.endsWith('.json'))) {
      const definition = json(join(directory, file))
      const source = { type, definition, copy: translations[definition.id] }
      assert.ok(parseCatalogSource(type, definition, source.copy), definition.id)
      const draft = definition.power ? catalogHeroDraft(source) : catalogCardDraft(source)
      const rules = definition.power ?? definition
      const template = definition.power ? source.copy.power : source.copy

      assert.equal(descriptionPreview(template, rules, text, definition.id).valid, true, definition.id)
      assert.doesNotThrow(() => abilityPreview(draft, rules, text), definition.id)

      const original = structuredClone(source)
      const result = roundTrip(source)

      assert.deepEqual(JSON.parse(JSON.stringify(result)), original, definition.id)
      assert.deepEqual(source, original, definition.id)

      const edited = roundTrip(source, { name: '이름 변경' })

      assert.deepEqual(JSON.parse(JSON.stringify(edited)), { ...original, copy: { ...original.copy, name: '이름 변경' } }, definition.id)
    }
  }
})

test('퐁듀 경의 도발 오라는 편집 행으로 열리며 대상을 변경하고 다시 불러올 수 있다', () => {
  const definition = JSON.parse(readFileSync('src/data/cards/neutral/neutral-lord-fondue.json', 'utf8'))
  const copy = JSON.parse(readFileSync('src/locales/ko/cards/neutral.json', 'utf8'))[definition.id]
  const source = { type: DEVELOPMENT_UPDATE.CARD, definition, copy }
  const rows = catalogAbilities(source)

  assert.equal(rows.length, 1)
  assert.equal(rows[0].kind, 'aura')
  assert.equal(rows[0].tag, 'taunt')
  assert.equal(rows[0].target, 'allOtherFriendlyUnits')
  const edited = roundTrip(source, { abilities: [{ ...rows[0], target: 'self' }] })

  assert.deepEqual(edited.definition.auras, [{ ...definition.auras[0], target: 'self' }])
  assert.equal(catalogAbilities(edited)[0].target, 'self')
})

test('공식 선택 효과의 수치와 이름을 수정하면 해당 규칙과 선택지 번역만 바뀐다', () => {
  const definition = JSON.parse(readFileSync('src/data/cards/neutral/neutral-tactical-pivot.json', 'utf8'))
  const copy = JSON.parse(readFileSync('src/locales/ko/cards/neutral.json', 'utf8'))[definition.id]
  const source = { type: DEVELOPMENT_UPDATE.CARD, definition, copy }
  const rows = catalogAbilities(source)
  const option = rows[0].rule.options[0]

  option.effects[0].amount = 4
  option.name = '새 전술'

  const result = roundTrip(source, { abilities: rows })
  const expected = structuredClone(source)

  expected.definition.effects[0].options[0].effects[0].amount = 4
  expected.copy.effects[definition.id].options[option.id].name = '새 전술'
  assert.deepEqual(JSON.parse(JSON.stringify(result)), expected)
})
