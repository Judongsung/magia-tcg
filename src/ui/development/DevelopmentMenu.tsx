import { useState } from 'react'
import { DialogCloseButton } from '../shared/overlays/DialogCloseButton.tsx'
import { WORKSHOP_EDITOR, type WorkshopEditor } from '../../constants/workshop.ts'
import type { GameText } from '../../locales/types.ts'
import { backupCatalog } from './catalog/catalogRequests.ts'
import './development.css'

const BACKUP_PATH_PLACEHOLDER = '{path}'

export default function DevelopmentMenu({ text, onEdit, onCardStats, onNpc, onStartingDecks, onSimulation }: {
  onCardStats: () => void
  text: GameText; onEdit: (editor: WorkshopEditor) => void; onNpc: () => void; onStartingDecks: () => void; onSimulation: () => void
}) {
  const [backingUp, setBackingUp] = useState(false)
  const [notice, setNotice] = useState('')
  const labels = text.development

  async function backup() {
    setBackingUp(true)
    setNotice('')

    try {
      const { path } = await backupCatalog(text)

      setNotice(labels.backupSaved.replace(BACKUP_PATH_PLACEHOLDER, () => path))
    } catch (error) {
      console.error('Could not back up development data', error)
      setNotice(labels.backupError)
    } finally {
      setBackingUp(false)
    }
  }

  return <>
    <h2 id="heading-development">{text.title.development}</h2>
    <div className="title-panel__actions">
      <button type="button" className="menu-button" disabled={backingUp} onClick={() => onEdit(WORKSHOP_EDITOR.CARD)}>{labels.editCards}</button>
      <button type="button" className="menu-button" disabled={backingUp} onClick={onCardStats}>{labels.cardStats.title}</button>
      <button type="button" className="menu-button" disabled={backingUp} onClick={() => onEdit(WORKSHOP_EDITOR.HERO)}>{labels.editHeroes}</button>
      <button type="button" className="menu-button" disabled={backingUp} onClick={onNpc}>{labels.editNpc}</button>
      <button type="button" className="menu-button" disabled={backingUp} onClick={onStartingDecks}>{labels.editStartingDecks}</button>
      <button type="button" className="menu-button" disabled={backingUp} onClick={onSimulation}>{labels.simulation.title}</button>
      <button type="button" className="menu-button" disabled={backingUp} onClick={backup}>{backingUp ? labels.backingUp : labels.backup}</button>
    </div>
    <DialogCloseButton label={text.title.back} disabled={backingUp} />
    {notice && <p role="status" className="development-backup-notice">{notice}</p>}
  </>
}
