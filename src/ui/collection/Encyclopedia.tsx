import { useState, type Ref } from 'react'
import type { GameText } from '../../locales/types.ts'
import { CardCatalog } from './CardCatalog.tsx'
import { HeroCatalog } from './HeroCatalog.tsx'
import { KeywordCatalog } from './KeywordCatalog.tsx'
import { TitlePanel } from '../title/TitlePanel.tsx'
import { DialogCloseButton } from '../shared/overlays/DialogCloseButton.tsx'

const CATALOG_VIEW = {
  CARDS: 'cards',
  HEROES: 'heroes',
  KEYWORDS: 'keywords',
} as const

type CatalogView = (typeof CATALOG_VIEW)[keyof typeof CATALOG_VIEW]

const CATALOGS = {
  [CATALOG_VIEW.CARDS]: { label: 'name', Content: CardCatalog },
  [CATALOG_VIEW.HEROES]: { label: 'heroes', Content: HeroCatalog },
  [CATALOG_VIEW.KEYWORDS]: { label: 'keywords', Content: KeywordCatalog },
} as const

export function Encyclopedia({ text, ref }: { text: GameText; ref: Ref<HTMLDialogElement> }) {
  const [catalog, setCatalog] = useState<CatalogView | null>(null)
  const active = catalog === null ? null : CATALOGS[catalog]

  return (
    <TitlePanel ref={ref} className={active ? 'catalog-panel' : undefined}
      aria-labelledby="heading-encyclopedia" onClose={() => setCatalog(null)}>
      {active ? (
        <section className="catalog-page">
          <header className="catalog-heading">
            <h2 id="heading-encyclopedia">{text.catalog[active.label]}</h2>
            <DialogCloseButton label={text.title.previous} onClick={() => setCatalog(null)} />
          </header>
          <active.Content text={text} />
        </section>
      ) : (
        <>
          <h2 id="heading-encyclopedia">{text.title.encyclopedia}</h2>
          <div className="title-panel__actions">
            {Object.values(CATALOG_VIEW).map(id => (
              <button key={id} type="button" className="menu-button" onClick={() => setCatalog(id)}>
                {text.catalog[CATALOGS[id].label]}
              </button>
            ))}
          </div>
          <DialogCloseButton label={text.title.back} />
        </>
      )}
    </TitlePanel>
  )
}
