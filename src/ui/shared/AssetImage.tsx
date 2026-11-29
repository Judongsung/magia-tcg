import { useState, type ComponentProps } from 'react'
import { FALLBACK_IMAGE_PATH } from '../../constants/assets.ts'

const FALLBACK_URL = import.meta.env.BASE_URL + FALLBACK_IMAGE_PATH

type AssetImageProps = Omit<ComponentProps<'img'>, 'src' | 'srcSet'> & {
  assetPath?: string
}

export function AssetImage({ assetPath, alt = '', onError, ...props }: AssetImageProps) {
  const path = assetPath?.trim()
  const url = path ? import.meta.env.BASE_URL + path : FALLBACK_URL
  const [failedUrl, setFailedUrl] = useState<string>()
  const src = failedUrl === url ? FALLBACK_URL : url

  return <img key={url} {...props} src={src} alt={alt} onError={event => {
    if (src !== FALLBACK_URL) setFailedUrl(url)
    onError?.(event)
  }} />
}
