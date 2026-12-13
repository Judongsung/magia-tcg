import { useRef, useState, type Ref } from 'react'
import { OPPONENT_PLAY_SPEED } from '../../constants/battle/presentation.ts'
import { loadOpponentPlaySpeed, saveOpponentPlaySpeed } from '../../storage/battle/presentationSettings.ts'
import { clearSavedGameData } from '../../storage/settings/savedData.ts'
import { availableLocales } from '../../locales/index.ts'
import type { GameText } from '../../locales/types.ts'
import { TitlePanel } from '../title/TitlePanel.tsx'
import { DialogCloseButton } from '../shared/overlays/DialogCloseButton.tsx'
import './settings-panel.css'

const LARGE_TEXT_CLASS = 'large-text'
const LANGUAGE_OPTIONS = availableLocales.map(code => ({ code, name: new Intl.DisplayNames(code, { type: 'language' }).of(code) ?? code }))

interface SettingsPanelProps {
  text: GameText['title']
  language: string
  onLanguageChange: (language: string) => void
  ref: Ref<HTMLDialogElement>
}

export function SettingsPanel({ text, language, onLanguageChange, ref }: SettingsPanelProps) {
  const [opponentPlaySpeed, setOpponentPlaySpeed] = useState(loadOpponentPlaySpeed)
  const [settingsSaveFailed, setSettingsSaveFailed] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const cancelDeleteButton = useRef<HTMLButtonElement>(null)

  function updateSetting(save: () => void) {
    try {
      save()
      setSettingsSaveFailed(false)
    } catch (error) {
      console.error('Could not save game setting', error)
      setSettingsSaveFailed(true)
    }
  }

  function changeOpponentPlaySpeed(value: string) {
    const speed = Object.values(OPPONENT_PLAY_SPEED).find(option => option === value)

    if (!speed) return

    updateSetting(() => {
      saveOpponentPlaySpeed(speed)
      setOpponentPlaySpeed(speed)
    })
  }

  function openDeleteDialog() {
    setDeleteFailed(false)
    deleteDialog.current?.showModal()
    cancelDeleteButton.current?.focus()
  }

  function deleteSavedData() {
    try {
      clearSavedGameData(window.localStorage)
    } catch (error) {
      console.error('Could not delete saved game data', error)
      setDeleteFailed(true)

      return
    }

    window.location.reload()
  }

  return <>
    <TitlePanel aria-labelledby="heading-settings" ref={ref}>
      <h2 id="heading-settings">{text.settings}</h2>
      <div className="settings-row">
        <span id="label-language">{text.language}</span>
        <select aria-labelledby="label-language" value={language}
          onChange={event => {
            const next = event.currentTarget.value

            updateSetting(() => onLanguageChange(next))
          }}>
          {LANGUAGE_OPTIONS.map(({ code, name }) => <option key={code} value={code} lang={code}>{name}</option>)}
        </select>
      </div>
      <div className="settings-row">
        <span id="label-large-text">{text.largeText}</span>
        <input type="checkbox" aria-labelledby="label-large-text" defaultChecked={document.documentElement.classList.contains(LARGE_TEXT_CLASS)} onChange={event => {
          document.documentElement.classList.toggle(LARGE_TEXT_CLASS, event.currentTarget.checked)
        }} />
      </div>
      <div className="settings-row">
        <span id="label-opponent-play-speed">{text.opponentPlaySpeed}</span>
        <select aria-labelledby="label-opponent-play-speed" value={opponentPlaySpeed}
          onChange={event => changeOpponentPlaySpeed(event.currentTarget.value)}>
          {Object.values(OPPONENT_PLAY_SPEED).map(speed => <option key={speed} value={speed}>{text.opponentPlaySpeeds[speed]}</option>)}
        </select>
      </div>
      {settingsSaveFailed && <p role="alert">{text.settingsSaveError}</p>}
      <div className="title-panel__actions">
        <button type="button" className="menu-button" onClick={openDeleteDialog}>{text.deleteSavedData}</button>
      </div>
      <DialogCloseButton label={text.back} />
    </TitlePanel>
    <TitlePanel role="alertdialog" aria-labelledby="heading-delete-saved-data" aria-describedby="description-delete-saved-data"
      ref={deleteDialog}>
      <h2 id="heading-delete-saved-data">{text.deleteSavedData}</h2>
      <p id="description-delete-saved-data">{text.deleteSavedDataWarning}</p>
      {deleteFailed && <p role="alert">{text.deleteSavedDataError}</p>}
      <form method="dialog" className="title-panel__actions title-panel__actions--row">
        <button type="button" className="menu-button" onClick={deleteSavedData}>{text.deleteSavedDataConfirm}</button>
        <button type="submit" className="menu-button" ref={cancelDeleteButton}>{text.cancel}</button>
      </form>
    </TitlePanel>
  </>
}
