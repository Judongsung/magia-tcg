import { PNG_MIME_TYPE } from '../constants/assets.ts'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const SVG_DATA_PREFIX = 'data:image/svg+xml;charset=utf-8,'
const DATA_URL_PREFIX = 'data:'
const CSS_URL = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)/g
const EXPORT_SCALE = 2

async function resourceDataUrl(url: string): Promise<string> {
  if (url.startsWith(DATA_URL_PREFIX)) return url

  const response = await fetch(url)

  if (!response.ok) throw new Error(`Could not fetch image render resource: ${response.status} ${url}`)

  const blob = await response.blob()

  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function embedFont(rule: CSSFontFaceRule, baseUrl: string) {
  const src = rule.style.getPropertyValue('src')
  const urls = [...src.matchAll(CSS_URL)]
  const embedded = await Promise.all(urls.map(async match => {
    const url = new URL(match[1] ?? match[2] ?? match[3], baseUrl)

    return [match[0], `url("${await resourceDataUrl(url.href)}")`] as const
  }))

  return embedded.reduce((css, [original, replacement]) => css.replace(original, replacement), rule.cssText)
}

async function embeddedFonts(families: Set<string>) {
  const rules: Promise<string>[] = []

  for (const sheet of Array.from(document.styleSheets)) {
    const baseUrl = sheet.href ?? document.baseURI

    if (new URL(baseUrl).origin !== location.origin) continue

    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue

      const family = rule.style.getPropertyValue('font-family').replaceAll(/['"]/g, '')

      if (families.has(family)) rules.push(embedFont(rule, baseUrl))
    }
  }

  return (await Promise.all(rules)).join('\n')
}

// Captures a static DOM subtree with its current computed styles and embedded resources.
export async function elementToPng(element: HTMLElement): Promise<Blob> {
  await document.fonts.ready

  const width = element.offsetWidth
  const height = element.offsetHeight
  const copy = element.cloneNode(true) as HTMLElement
  const elements = [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))]
  const copies = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('*'))]
  const families = new Set<string>()
  const images: Promise<void>[] = []

  if (!width || !height) throw new Error('Cannot capture an element with no layout')

  elements.forEach((source, index) => {
    const style = getComputedStyle(source)
    const target = copies[index]

    for (const property of Array.from(style)) target.style.setProperty(property, style.getPropertyValue(property))
    for (const family of style.fontFamily.split(',')) families.add(family.replaceAll(/['"]/g, '').trim())

    if (source instanceof HTMLImageElement && target instanceof HTMLImageElement) {
      target.removeAttribute('srcset')
      target.removeAttribute('sizes')
      target.removeAttribute('loading')
      images.push(resourceDataUrl(source.currentSrc || source.src).then(url => { target.src = url }))
    }
  })
  copy.style.margin = '0'

  const [fontCss] = await Promise.all([embeddedFonts(families), ...images])
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg')
  const style = document.createElementNS(SVG_NAMESPACE, 'style')
  const frame = document.createElementNS(SVG_NAMESPACE, 'foreignObject')
  const canvas = document.createElement('canvas')
  const draw = canvas.getContext('2d')
  const image = new Image()

  if (!draw) throw new Error('Could not create an image capture canvas')

  svg.setAttribute('width', String(width * EXPORT_SCALE))
  svg.setAttribute('height', String(height * EXPORT_SCALE))
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  style.textContent = fontCss
  frame.setAttribute('width', String(width))
  frame.setAttribute('height', String(height))
  frame.append(copy)
  svg.append(style, frame)

  image.src = SVG_DATA_PREFIX + encodeURIComponent(new XMLSerializer().serializeToString(svg))
  await image.decode()

  canvas.width = width * EXPORT_SCALE
  canvas.height = height * EXPORT_SCALE
  draw.drawImage(image, 0, 0)

  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Could not encode captured image as PNG')), PNG_MIME_TYPE))
}
