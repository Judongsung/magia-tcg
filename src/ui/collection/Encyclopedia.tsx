import { KeywordText } from '../shared/KeywordText.tsx'
import { useState, type Ref } from 'react'
import type { GameText } from '../../locales/types.ts'
import { CardCatalog } from './CardCatalog.tsx'

export function Encyclopedia({ text, ref }: { text: GameText; ref: Ref<HTMLDialogElement> }) {
  const [catalogOpen, setCatalogOpen] = useState(false)
  return (
    <dialog ref={ref} className={catalogOpen ? 'title-panel catalog-panel' : 'title-panel'}
      aria-labelledby="heading-encyclopedia" onClose={() => setCatalogOpen(false)}>
      {catalogOpen ? <CardCatalog text={text} onBack={() => setCatalogOpen(false)} /> : (
        <>
          <h2 id="heading-encyclopedia">{text.title.encyclopedia}</h2>
          <button type="button" className="menu-button catalog-entry" onClick={() => setCatalogOpen(true)}>
            {text.catalog.name}
          </button>
          <dl className="keyword-list">
            {Object.entries(text.keywords).map(([id, keyword]) => (
              <div key={id}>
                <dt>{keyword.name}</dt>
                <dd><KeywordText {...keyword} /></dd>
              </div>
            ))}
          </dl>
          <form method="dialog"><button className="menu-button">{text.title.back}</button></form>
        </>
      )}
    </dialog>
  )
}
