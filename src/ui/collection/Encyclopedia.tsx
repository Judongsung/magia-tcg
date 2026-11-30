import { useState, type Ref } from 'react'
import type { GameText } from '../../locales/types.ts'
import { CardCatalog } from './CardCatalog.tsx'
import { HeroCatalog } from './HeroCatalog.tsx'
import { TitlePanel } from '../title/TitlePanel.tsx'

const CATALOG_VIEW = {
  CARDS: 'cards',
  HEROES: 'heroes',
} as const

export function Encyclopedia({ text, ref }: { text: GameText; ref: Ref<HTMLDialogElement> }) {
  const [catalog, setCatalog] = useState<(typeof CATALOG_VIEW)[keyof typeof CATALOG_VIEW] | null>(null)

  return (
    <TitlePanel ref={ref} className={catalog ? 'catalog-panel' : undefined}
      aria-labelledby="heading-encyclopedia" onClose={() => setCatalog(null)}>
      {catalog ? (
        <section className="catalog-page">
          <header className="catalog-heading">
            <h2 id="heading-encyclopedia">{catalog === CATALOG_VIEW.CARDS ? text.catalog.name : text.catalog.heroes}</h2>
            <button className="menu-button" type="button" onClick={() => setCatalog(null)}>{text.title.previous}</button>
          </header>
          {catalog === CATALOG_VIEW.CARDS ? <CardCatalog text={text} /> : <HeroCatalog text={text} />}
        </section>
      ) : (
        <>
          <h2 id="heading-encyclopedia">{text.title.encyclopedia}</h2>
          <div className="title-panel__actions">
            <button type="button" className="menu-button" onClick={() => setCatalog(CATALOG_VIEW.CARDS)}>{text.catalog.name}</button>
            <button type="button" className="menu-button" onClick={() => setCatalog(CATALOG_VIEW.HEROES)}>{text.catalog.heroes}</button>
            <form method="dialog"><button className="menu-button">{text.title.back}</button></form>
          </div>
        </>
      )}
    </TitlePanel>
  )
}
