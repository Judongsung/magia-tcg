import { useLayoutEffect, useRef } from 'react'
import type { AbilityText } from '../../../locales/types.ts'
import { KeywordText } from '../KeywordText.tsx'

// Sizes at the 240px design width. Tighten line spacing before shrinking the type.
const RULE_SIZES = [
  [12, 1.4], [12, 1.25], [12, 1.2], [11.5, 1.25], [11, 1.24],
  [10.5, 1.24], [10.25, 1.24], [10, 1.28], [10, 1.18], [10, 1.15], [9.5, 1.15],
] as const
const TITLE_SIZE = { MAX: 18, MIN: 11, STEP: .5 }

function fitCardText(title: HTMLElement, rules: HTMLElement) {
  if (!rules.clientWidth) return

  for (let size = TITLE_SIZE.MAX; size >= TITLE_SIZE.MIN; size -= TITLE_SIZE.STEP) {
    title.style.fontSize = `calc(${size} * var(--card-px))`
    if (title.scrollWidth <= title.clientWidth) break
  }

  for (const [size, lineHeight] of RULE_SIZES) {
    rules.style.fontSize = `calc(${size} * var(--card-px))`
    rules.style.lineHeight = String(lineHeight)
    if (rules.scrollHeight <= rules.clientHeight) break
  }
}

export function CardText({ copy }: { copy: AbilityText }) {
  const name = useRef<HTMLElement>(null)
  const effect = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const title = name.current!
    const rules = effect.current!
    const fit = () => fitCardText(title, rules)
    const observer = new ResizeObserver(fit)

    fit()
    observer.observe(rules)
    document.fonts.addEventListener('loadingdone', fit)

    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [copy.name, copy.text, copy.textParts])

  return <>
    <strong className="game-card__name" title={copy.name} ref={name}>{copy.name}</strong>
    <span className="game-card__rules" ref={effect}><KeywordText {...copy} /></span>
  </>
}
