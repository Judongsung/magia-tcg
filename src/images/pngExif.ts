import { PNG_MIME_TYPE } from '../constants/assets.ts'

const PNG_SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)
const CHUNK = { HEADER: 'IHDR', EXIF: 'eXIf', PIXELS: 'IDAT', END: 'IEND' } as const
const CHUNK_TYPE_OFFSET = 4
const CHUNK_DATA_OFFSET = 8
const CHUNK_OVERHEAD = 12
const CRC_POLYNOMIAL = 0xedb88320
const TIFF_MAGIC = 42
const TIFF_BYTE_ORDER = { LITTLE: 0x4949, BIG: 0x4d4d } as const
const TIFF_TYPE = { LONG: 4, UNDEFINED: 7 } as const
const TIFF_TAG = { EXIF_IFD: 0x8769, USER_COMMENT: 0x9286 } as const
const IFD_HEADER_SIZE = 2
const IFD_ENTRY_SIZE = 12
const IFD_NEXT_OFFSET_SIZE = 4
const TIFF_FIRST_IFD_OFFSET = 8
const COMMENT_ENCODING = { UNICODE: 'UNICODE\0', ASCII: 'ASCII\0\0\0' } as const
const COMMENT_ENCODING_SIZE = 8
const ASCII = new TextDecoder()

function viewOf(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff

  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? CRC_POLYNOMIAL : 0)
  }

  return (crc ^ 0xffffffff) >>> 0
}

function inspectPng(bytes: Uint8Array) {
  const view = viewOf(bytes)
  let headerEnd = 0
  let hasPixels = false
  let profile: Uint8Array | undefined

  if (!PNG_SIGNATURE.every((byte, index) => byte === bytes[index])) throw new Error('Expected a PNG image')

  for (let offset = PNG_SIGNATURE.length; offset + CHUNK_OVERHEAD <= bytes.length;) {
    const length = view.getUint32(offset)
    const dataStart = offset + CHUNK_DATA_OFFSET
    const dataEnd = dataStart + length
    const end = dataEnd + CHUNK_OVERHEAD - CHUNK_DATA_OFFSET
    const type = ASCII.decode(bytes.subarray(offset + CHUNK_TYPE_OFFSET, dataStart))

    if (end > bytes.length) throw new Error('Incomplete PNG chunk')
    if (!headerEnd) {
      if (type !== CHUNK.HEADER || length !== 13) throw new Error('Invalid PNG header')

      headerEnd = end
    }
    if (type === CHUNK.EXIF) {
      if (profile) throw new Error('Multiple PNG Exif chunks')
      if (crc32(bytes.subarray(offset + CHUNK_TYPE_OFFSET, dataEnd)) !== view.getUint32(dataEnd)) throw new Error('Invalid PNG Exif checksum')

      profile = bytes.subarray(dataStart, dataEnd)
    }
    if (type === CHUNK.PIXELS) hasPixels = true
    if (type === CHUNK.END && length === 0 && hasPixels) return { headerEnd, profile }

    offset = end
  }

  throw new Error('Incomplete PNG image')
}

function findTag(view: DataView, directory: number, tag: number, littleEndian: boolean) {
  if (directory < TIFF_FIRST_IFD_OFFSET || directory + IFD_HEADER_SIZE > view.byteLength) throw new Error('Invalid Exif directory offset')

  const entries = view.getUint16(directory, littleEndian)
  const start = directory + IFD_HEADER_SIZE
  const end = start + entries * IFD_ENTRY_SIZE

  if (end + IFD_NEXT_OFFSET_SIZE > view.byteLength) throw new Error('Incomplete Exif directory')

  for (let entry = start; entry < end; entry += IFD_ENTRY_SIZE) {
    if (view.getUint16(entry, littleEndian) !== tag) continue

    return {
      type: view.getUint16(entry + 2, littleEndian),
      count: view.getUint32(entry + 4, littleEndian),
      value: view.getUint32(entry + 8, littleEndian),
    }
  }
}

function readComment(profile: Uint8Array) {
  const view = viewOf(profile)

  if (profile.length < TIFF_FIRST_IFD_OFFSET) throw new Error('Incomplete Exif header')

  const byteOrder = view.getUint16(0)
  const littleEndian = byteOrder === TIFF_BYTE_ORDER.LITTLE

  if ((!littleEndian && byteOrder !== TIFF_BYTE_ORDER.BIG) || view.getUint16(2, littleEndian) !== TIFF_MAGIC) {
    throw new Error('Invalid Exif header')
  }

  const directory = findTag(view, view.getUint32(4, littleEndian), TIFF_TAG.EXIF_IFD, littleEndian)

  if (!directory) return undefined
  if (directory.type !== TIFF_TYPE.LONG || directory.count !== 1) throw new Error('Invalid Exif directory pointer')

  const comment = findTag(view, directory.value, TIFF_TAG.USER_COMMENT, littleEndian)

  if (!comment) return undefined
  if (comment.type !== TIFF_TYPE.UNDEFINED || comment.count < COMMENT_ENCODING_SIZE
    || comment.value < TIFF_FIRST_IFD_OFFSET || comment.value + comment.count > profile.length) throw new Error('Invalid Exif UserComment')

  const start = comment.value + COMMENT_ENCODING_SIZE
  const encoding = ASCII.decode(profile.subarray(comment.value, start))
  const payload = profile.subarray(start, comment.value + comment.count)

  if (encoding === COMMENT_ENCODING.ASCII) return ASCII.decode(payload)
  if (encoding !== COMMENT_ENCODING.UNICODE) throw new Error('Unsupported Exif UserComment encoding')

  return new TextDecoder(littleEndian ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(payload)
}

function writeDirectory(view: DataView, offset: number, tag: number, type: number, count: number, value: number) {
  const entry = offset + IFD_HEADER_SIZE

  view.setUint16(offset, 1, true)
  view.setUint16(entry, tag, true)
  view.setUint16(entry + 2, type, true)
  view.setUint32(entry + 4, count, true)
  view.setUint32(entry + 8, value, true)
}

function encodeExifChunk(comment: string) {
  const directorySize = IFD_HEADER_SIZE + IFD_ENTRY_SIZE + IFD_NEXT_OFFSET_SIZE
  const exifDirectory = TIFF_FIRST_IFD_OFFSET + directorySize
  const commentOffset = exifDirectory + directorySize
  const commentSize = COMMENT_ENCODING_SIZE + comment.length * 2
  const profileSize = commentOffset + commentSize
  const chunk = new Uint8Array(profileSize + CHUNK_OVERHEAD)
  const view = viewOf(chunk)
  const profile = viewOf(chunk.subarray(CHUNK_DATA_OFFSET, CHUNK_DATA_OFFSET + profileSize))
  const encoder = new TextEncoder()

  view.setUint32(0, profileSize)
  chunk.set(encoder.encode(CHUNK.EXIF), CHUNK_TYPE_OFFSET)
  profile.setUint16(0, TIFF_BYTE_ORDER.LITTLE)
  profile.setUint16(2, TIFF_MAGIC, true)
  profile.setUint32(4, TIFF_FIRST_IFD_OFFSET, true)
  writeDirectory(profile, TIFF_FIRST_IFD_OFFSET, TIFF_TAG.EXIF_IFD, TIFF_TYPE.LONG, 1, exifDirectory)
  writeDirectory(profile, exifDirectory, TIFF_TAG.USER_COMMENT, TIFF_TYPE.UNDEFINED, commentSize, commentOffset)
  chunk.set(encoder.encode(COMMENT_ENCODING.UNICODE), CHUNK_DATA_OFFSET + commentOffset)
  for (let index = 0; index < comment.length; index++) {
    profile.setUint16(commentOffset + COMMENT_ENCODING_SIZE + index * 2, comment.charCodeAt(index), true)
  }
  view.setUint32(CHUNK_DATA_OFFSET + profileSize, crc32(chunk.subarray(CHUNK_TYPE_OFFSET, CHUNK_DATA_OFFSET + profileSize)))

  return chunk
}

export async function addPngExifComment(image: Blob, comment: string): Promise<Blob> {
  const bytes = new Uint8Array(await image.arrayBuffer())
  const { headerEnd, profile } = inspectPng(bytes)

  if (profile) throw new Error('PNG already has Exif metadata')

  return new Blob([bytes.subarray(0, headerEnd), encodeExifChunk(comment), bytes.subarray(headerEnd)], { type: PNG_MIME_TYPE })
}

export async function readPngExifComment(image: Blob): Promise<string | undefined> {
  const { profile } = inspectPng(new Uint8Array(await image.arrayBuffer()))

  return profile ? readComment(profile) : undefined
}
