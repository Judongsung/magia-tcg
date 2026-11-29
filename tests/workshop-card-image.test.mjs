import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { ABILITY_KIND } from '../src/constants/workshop.ts'
import { EFFECT } from '../src/constants/effects.ts'
import { createCardDraft } from '../src/data/workshop/cardDraft.ts'
import { readWorkshopCardImage, writeWorkshopCardImage } from '../src/data/workshop/cardImage.ts'
import { newRule } from '../src/data/workshop/effectRules.ts'
import { addPngExifComment, readPngExifComment } from '../src/images/pngExif.ts'

const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==', 'base64')
const HEADER_END = 33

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
    ...createCardDraft(), name: '복원할 카드', cost: 3, attack: 5, health: 6,
    abilities: [{ id: 'draw', kind: ABILITY_KIND.TRIGGERED, rule: { ...newRule(EFFECT.DRAW), amount: 2 } }],
    artwork: { url: 'data:image/webp;base64,ZmFrZS1hcnQ=', crop: { x: 0.25, y: 0.75, zoom: 1.5 } },
  }
  const image = await writeWorkshopCardImage(new Blob([PIXEL_PNG]), card)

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
