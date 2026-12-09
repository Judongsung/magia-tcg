import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { ABILITY_KIND } from '../../src/constants/workshop.ts'
import { EFFECT } from '../../src/constants/cards/effects.ts'
import { registerBattleCards } from '../../src/data/cards/index.ts'
import { workshopBattleLibrary } from '../../src/data/workshop/includedCards.ts'
import { getGameText } from '../../src/locales/index.ts'
import { draftCardDefinition, createCardDraft } from '../../src/data/workshop/cardDraft.ts'
import { readWorkshopCardImage, writeWorkshopCardImage } from '../../src/data/workshop/images/cardImage.ts'
import { createHeroDraft } from '../../src/data/workshop/heroDraft.ts'
import { readWorkshopHeroImage, writeWorkshopHeroImage } from '../../src/data/workshop/images/heroImage.ts'
import { createAbility } from '../../src/data/workshop/effects/abilities.ts'
import { newRule } from '../../src/data/workshop/effects/effectDraft.ts'
import { addPngExifComment, readPngExifComment } from '../../src/images/pngExif.ts'

const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==', 'base64')
const HEADER_END = 33

test('영웅 PNG에서 초상화와 사용·지속 효과, 대사를 복원하고 카드 PNG와 구별한다', async () => {
  const hero = { ...createHeroDraft(), name: '인도자', powerName: '이정표', cost: 3, dialogues: ['여기야.', '따라와.'],
    abilities: [createAbility.triggered('cast'), createAbility.continuous('passive')],
    artwork: { url: 'data:image/webp;base64,ZmFrZS1hcnQ=', crop: { x: .25, y: .6, zoom: 1.5 } } }
  const plain = new Blob([PIXEL_PNG])
  const image = await writeWorkshopHeroImage(plain, { ...hero, includedInGame: false })
  const card = await writeWorkshopCardImage(plain, createCardDraft())

  assert.deepEqual(await readWorkshopHeroImage(image), JSON.parse(JSON.stringify(hero)))
  await assert.rejects(readWorkshopHeroImage(card), /unsupported workshop hero/i)
  await assert.rejects(readWorkshopCardImage(image), /unsupported workshop card/i)
  await assert.rejects(readWorkshopHeroImage(plain), /no workshop hero metadata/i)
})

test('PNG에 64 KiB를 넘는 유니코드 Exif 주석을 넣어도 기존 이미지 데이터가 유지된다', async () => {
  const comment = '카드 💫 ' + '가'.repeat(36_000)
  const image = await addPngExifComment(new Blob([PIXEL_PNG]), comment)
  const bytes = Buffer.from(await image.arrayBuffer())
  const profileSize = bytes.readUInt32BE(HEADER_END)
  const checksumOffset = HEADER_END + 8 + profileSize

  assert.equal(bytes.toString('ascii', HEADER_END + 4, HEADER_END + 8), 'eXIf')
  assert.equal(bytes.readUInt32BE(checksumOffset), crc32(bytes.subarray(HEADER_END + 4, checksumOffset)))
  assert.deepEqual(Buffer.concat([bytes.subarray(0, HEADER_END), bytes.subarray(checksumOffset + 4)]), PIXEL_PNG)
  assert.equal(await readPngExifComment(image), comment)
})

test('카드 이미지에서 ID, 효과, 원본 일러스트와 크롭을 복원한다', async () => {
  const card = {
    ...createCardDraft(), name: '복원할 카드', cost: 3, attack: 5, health: 6, collectible: false,
    abilities: [{ id: 'draw', kind: ABILITY_KIND.TRIGGERED, rule: { ...newRule(EFFECT.DRAW), amount: 2 } }],
    artwork: { url: 'data:image/webp;base64,ZmFrZS1hcnQ=', crop: { x: 0.25, y: 0.75, zoom: 1.5 } },
  }
  const image = await writeWorkshopCardImage(new Blob([PIXEL_PNG]), { ...card, includedInGame: false })

  assert.deepEqual(await readWorkshopCardImage(image), JSON.parse(JSON.stringify(card)))
})

test('손상된 Exif, 카드 정보가 없는 PNG, 유효하지 않은 카드 데이터는 가져올 수 없다', async () => {
  const plain = new Blob([PIXEL_PNG])
  const image = await addPngExifComment(plain, JSON.stringify({ format: 'magia-tcg.workshop.card', version: 1, card: {} }))
  const damaged = new Uint8Array(await image.arrayBuffer())

  damaged[HEADER_END + 8] ^= 1

  await assert.rejects(readWorkshopCardImage(new Blob([damaged])), /checksum/i)
  await assert.rejects(readWorkshopCardImage(plain), /no workshop card metadata/i)
  await assert.rejects(readWorkshopCardImage(image), /invalid workshop card/i)
})

test('전투 등록 여부는 공방 목록·PNG의 공식 ID 충돌 판정에 영향을 주지 않는다', async () => {
  const draft = createCardDraft()
  const image = await writeWorkshopCardImage(new Blob([PIXEL_PNG]), draft)
  const check = async () => {
    const library = workshopBattleLibrary(getGameText(), [draft])

    assert.equal(library.loadFailed, false)
    assert.deepEqual(library.customCards.map(card => card.id), [draft.id])
    assert.equal((await readWorkshopCardImage(image)).id, draft.id)
  }

  await check()
  const release = registerBattleCards([draftCardDefinition(draft)])
  try { await check() } finally { release() }
  await check()
  const collision = await writeWorkshopCardImage(new Blob([PIXEL_PNG]), { ...draft, id: 'emp-recruit' })
  await assert.rejects(readWorkshopCardImage(collision), /built-in card ID/)
})

test('장비의 대상 제한, 강화, 사망 방지와 지속 효과는 이미지 복원 후에도 전투에 적용된다', async () => {
  const draft = { ...createCardDraft(), type: 'equipment', name: '연습 장비', preventLethalOnce: true,
    equip: { target: 'chosenFriendlyUnit', filter: { tag: 'machine' }, attack: 2, health: 3 },
    abilities: [createAbility.continuous('cost')] }
  const image = await writeWorkshopCardImage(new Blob([PIXEL_PNG]), draft)
  const restored = await readWorkshopCardImage(image)
  const card = draftCardDefinition(restored)

  assert.deepEqual(card.equip, draft.equip)
  assert.equal(card.preventLethalOnce, true)
  assert.equal(card.costModifiers[0].amount, -1)
  assert.equal(workshopBattleLibrary(getGameText(), [restored]).customCards.length, 1)
})
