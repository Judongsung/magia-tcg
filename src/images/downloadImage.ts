import { elementToPng } from './elementToPng.ts'

const DOWNLOAD_URL_LIFETIME_MS = 1000
const PNG_EXTENSION = '.png'

export async function downloadPreviewPng(element: HTMLElement, name: string, embed?: (image: Blob) => Promise<Blob>) {
  const image = await elementToPng(element)
  const filename = name.replace(/[<>:"/\\|?*]/g, '_') + PNG_EXTENSION

  downloadImage(embed ? await embed(image) : image, filename)
}

export function downloadImage(image: Blob, name: string) {
  const url = URL.createObjectURL(image)
  const link = document.createElement('a')

  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS)
}
