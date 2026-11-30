import { BASE_LOCALE } from '../../constants/locales.ts'
import type { GameText } from '../../locales/types.ts'
import { KeywordText } from '../shared/KeywordText.tsx'

export function KeywordCatalog({ text }: { text: GameText }) {
  const byName = new Intl.Collator(document.documentElement.lang || BASE_LOCALE)
  const entries = Object.entries(text.keywords).sort(([, a], [, b]) => byName.compare(a.name, b.name))

  return <dl className="catalog-scroll keyword-catalog" tabIndex={0}>
    {entries.map(([id, keyword]) => <div key={id}>
      <dt><strong>{keyword.name}</strong></dt>
      <dd><KeywordText {...keyword} /></dd>
    </div>)}
  </dl>
}
