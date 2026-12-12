import { useMemo, useRef, useState } from 'react'
import { DEVELOPMENT_UPDATE, OFFICIAL_HERO_ID_PREFIX } from '../../../constants/development.ts'
import { officialCatalogId, type HeroSource } from '../../../workshop/developmentCatalog.ts'
import { addHeroDraft, deleteHeroDraft, loadHeroDrafts, saveHeroDraft, setWorkshopHeroIncluded } from '../../../storage/workshop/savedHeroes.ts'
import { createHeroDraft, hasActivePower, heroDefinition, heroEditorText, heroPowerPreview, type HeroDraft } from '../../../workshop/heroDraft.ts'
import { readWorkshopHeroImage, writeWorkshopHeroImage } from '../../../workshop/images/heroImage.ts'
import { downloadPreviewPng } from '../../../images/downloadImage.ts'
import type { GameText } from '../../../locales/types.ts'
import { CardList } from '../../shared/cards/list/CardList.tsx'
import { ImageImportButton } from '../shared/ImageImportButton.tsx'
import { GameInclusionCheckbox } from '../shared/GameInclusionCheckbox.tsx'
import { CardWorkshopDialog } from '../shared/CardWorkshopDialog.tsx'
import { OfficialIdField } from '../shared/OfficialIdField.tsx'
import { useWorkshopDraft } from '../shared/useWorkshopDraft.ts'
import { useWorkshopSave, workshopSaveError, type WorkshopPublisher } from '../shared/useWorkshopSave.ts'
import { HeroEditor } from './HeroEditor.tsx'
import { useWorkshopBattle } from '../battle/useWorkshopBattle.tsx'
import { WorkshopLayout } from '../shared/WorkshopLayout.tsx'

const NAME_PLACEHOLDER = '{name}'

export function HeroWorkshop({ text: baseText, onBack, onBackToTitle, publish }: {
  text: GameText; onBack: () => void; onBackToTitle: () => void
  publish?: WorkshopPublisher<HeroSource>
}) {
  const text = useMemo(() => heroEditorText(baseText), [baseText])
  const labels = text.workshop
  const [library, setLibrary] = useState(() => {
    if (publish) return { heroes: [], message: '', loadFailed: false }

    try {
      const { entries, loadFailed } = loadHeroDrafts()

      return { heroes: entries, message: '', loadFailed }
    } catch (error) {
      console.error('Could not read workshop heroes', error)

      return { heroes: [], message: '', loadFailed: true }
    }
  })
  const { draft, open, edit, navigate, pendingNavigation, cancelNavigation, confirmNavigation } = useWorkshopDraft(createHeroDraft)
  const [deleting, setDeleting] = useState(false)
  const [transferringImage, setTransferringImage] = useState(false)
  const { persist, publishing } = useWorkshopSave(publish)
  const [officialSuffix, setOfficialSuffix] = useState('')
  const { battle, testHero } = useWorkshopBattle(text)
  const heroPreview = useRef<HTMLDivElement>(null)
  const saved = library.heroes.find(hero => hero.id === draft?.id)
  const preview = useMemo(() => draft && heroPowerPreview(draft, text), [draft, text])
  const complete = !!(draft?.name.trim() && draft.powerName.trim() && draft.abilities.length && preview?.valid)
  const officialId = publish && officialCatalogId(OFFICIAL_HERO_ID_PREFIX, officialSuffix)
  const canSave = complete && (!publish || Boolean(officialId))
  const heading = draft?.name.trim() || labels.newHero
  const saveLabel = publish ? text.development.save : labels.saveCard
  const busy = publishing || transferringImage

  function update(changes: Partial<HeroDraft>) {
    edit(changes)
    setLibrary(current => ({ ...current, message: '' }))
  }

  function openDraft(next: HeroDraft | null) {
    open(next)
    setOfficialSuffix('')
  }

  async function save() {
    if (!draft || !canSave || !preview) return false

    const hero = { ...draft, name: draft.name.trim(), powerName: draft.powerName.trim(),
      dialogues: draft.dialogues.map(line => line.trim()).filter(Boolean) }

    try {
      const heroes = await persist(() => saveHeroDraft(hero), officialId, () => ({
        type: DEVELOPMENT_UPDATE.HERO, definition: { ...heroDefinition(hero), opponentOnly: true },
        copy: { name: hero.name, dialogues: hero.dialogues, power: { ...preview.source, name: hero.powerName } },
      }))

      setLibrary(previous => ({ ...previous, heroes: heroes ?? previous.heroes, message: publish ? text.development.saved : labels.heroSaved }))
      open(hero)

      return true
    } catch (error) {
      console.error('Could not save workshop hero', error)
      setLibrary(current => ({ ...current, message: workshopSaveError(error, labels.heroSaveError, labels.artSaveQuota, Boolean(publish)) }))

      return false
    }
  }

  function remove() {
    if (!draft) return

    try {
      const heroes = saved ? deleteHeroDraft(draft.id) : library.heroes

      setLibrary({ ...library, heroes, message: labels.heroDeleted })
      setDeleting(false)
      openDraft(null)
    } catch (error) {
      console.error('Could not delete workshop hero', error)
      setLibrary(current => ({ ...current, message: workshopSaveError(error, labels.heroDeleteError, labels.artSaveQuota) }))
    }
  }

  function setIncluded(heroId: string, included: boolean) {
    try {
      setLibrary({ ...library, heroes: setWorkshopHeroIncluded(heroId, included), message: '' })
    } catch (error) {
      console.error('Could not update workshop hero availability', heroId, error)
      setLibrary(previous => ({ ...previous, message: workshopSaveError(error, labels.heroSaveError, labels.artSaveQuota) }))
    }
  }

  async function exportImage() {
    if (!draft || !complete || !heroPreview.current) return

    setTransferringImage(true)
    setLibrary(current => ({ ...current, message: '' }))

    try {
      await downloadPreviewPng(heroPreview.current, heading, image => writeWorkshopHeroImage(image, draft))
    } catch (error) {
      console.error('Could not export workshop hero image', draft.id, error)
      setLibrary(current => ({ ...current, message: labels.exportHeroImageError }))
    } finally {
      setTransferringImage(false)
    }
  }

  async function importImage(file: File) {
    setTransferringImage(true)

    try {
      const hero = await readWorkshopHeroImage(file)

      if (!heroPowerPreview(hero, text).valid) throw new Error(`Invalid imported hero description: ${hero.id}`)
      if (publish) {
        openDraft(hero)
        return
      }

      try {
        const { heroes, added } = addHeroDraft(hero)

        setLibrary(current => ({ ...current, heroes, message: added ? labels.heroImageImported : labels.heroImageDuplicate }))
        if (added) open(hero)
      } catch (error) {
        console.error('Could not store imported workshop hero', hero.id, error)
        setLibrary(current => ({ ...current, message: workshopSaveError(error, labels.heroSaveError, labels.artSaveQuota) }))
      }
    } catch (error) {
      console.error('Could not read workshop hero image', error)
      setLibrary(current => ({ ...current, message: labels.importHeroImageError }))
    } finally {
      setTransferringImage(false)
    }
  }

  function testPower() {
    if (!draft || !preview || !complete) return

    testHero(heroDefinition(draft), { name: heading, power: preview.copy, dialogues: draft.dialogues }, preview.source)
  }

  if (battle) return battle

  return <main className="card-workshop">
    <header className="card-workshop__header"><h1>{labels.createHero}</h1>
      <div className="card-workshop__navigation" inert={busy}>
        <button className="menu-button" onClick={() => navigate(onBack)}>{text.title.previous}</button>
        <button className="menu-button" onClick={() => navigate(onBackToTitle)}>{text.title.back}</button>
      </div>
    </header>
    <WorkshopLayout inert={busy} rail={
      <>
        <div className="card-workshop__actions">
          <button className="menu-button" onClick={() => navigate(() => openDraft(createHeroDraft()))}>{labels.addHero}</button>
          {draft && preview && <button type="button" className="menu-button" disabled={!complete} onClick={exportImage}>{labels.exportImage}</button>}
          <ImageImportButton label={labels.importHeroImage} onPick={file => navigate(() => { void importImage(file) })} />
        </div>
        {!publish && <aside className="card-workshop__sidebar"><h2>{labels.heroList}</h2>
          <div className="card-workshop__card-list">
            <CardList label={labels.heroList} text={text} selectedId={draft?.id} rows={library.heroes.map(hero => ({
              name: hero.name, item: { id: hero.id, cost: hasActivePower(hero) ? hero.cost : undefined,
                artUrl: hero.artwork?.url, artCrop: hero.artwork?.crop },
              control: <GameInclusionCheckbox checked={hero.includedInGame !== false}
                label={labels.includeInGame.replace(NAME_PLACEHOLDER, () => hero.name)}
                hint={labels.includeHeroInGameHint} onChange={checked => setIncluded(hero.id, checked)} />,
            }))} onSelect={id => {
              const hero = library.heroes.find(entry => entry.id === id)

              if (hero && hero.id !== draft?.id) navigate(() => open(hero))
            }} />
          </div>
        </aside>}
        {library.message && <p role="status">{library.message}</p>}
        {library.loadFailed && <p role="alert">{labels.heroReadError}</p>}
      </>
    }>
      {draft && preview ? <section key={draft.id} className="card-workshop__editor">
        <HeroEditor draft={draft} text={text} copy={preview.copy} preview={preview} update={update} previewRef={heroPreview}
          idField={publish && <OfficialIdField prefix={OFFICIAL_HERO_ID_PREFIX} suffix={officialSuffix} id={officialId} text={text} onChange={setOfficialSuffix} />}>
          {!complete && <p className="card-workshop__wide">{preview.valid ? labels.heroRequired : text.workshopEffects.invalid}</p>}
          <div className="card-workshop__wide card-workshop__actions">
            <button className="menu-button card-workshop__wide" disabled={!complete} onClick={testPower}>{text.workshopEffects.test}</button>
            <button className="menu-button" disabled={!canSave} onClick={save}>{saveLabel}</button>
            <button className="menu-button" onClick={() => setDeleting(true)}>{labels.deleteCard}</button>
          </div>
        </HeroEditor>
      </section> : <p className="card-workshop__empty">{labels.selectHero}</p>}
    </WorkshopLayout>
    {pendingNavigation && <CardWorkshopDialog title={labels.confirmHeroSave.replace(NAME_PLACEHOLDER, () => heading)}
      message={library.message} onCancel={() => { if (!publishing) cancelNavigation() }}>
      <button className="menu-button" disabled={publishing || !canSave} onClick={() => confirmNavigation(save)}>{saveLabel}</button>
      <button className="menu-button" disabled={publishing} onClick={() => confirmNavigation()}>{labels.discard}</button>
      <button className="menu-button" disabled={publishing} onClick={cancelNavigation}>{labels.cancel}</button>
    </CardWorkshopDialog>}
    {deleting && <CardWorkshopDialog title={labels.confirmHeroDelete.replace(NAME_PLACEHOLDER, () => heading)}
      message={library.message} onCancel={() => setDeleting(false)}>
      <button className="menu-button" onClick={remove}>{labels.deleteCard}</button>
      <button className="menu-button" onClick={() => setDeleting(false)}>{labels.cancel}</button>
    </CardWorkshopDialog>}
  </main>
}
