const DOWNLOAD_URL_LIFETIME_MS = 1000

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
