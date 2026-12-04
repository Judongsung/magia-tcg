import { useState, type Ref } from 'react'
import { OPPONENT_PLAY_SPEED } from '../../constants/battle/presentation.ts'
import { loadOpponentPlaySpeed, saveOpponentPlaySpeed } from '../../data/battle/presentationSettings.ts'
import { availableLocales } from '../../locales/index.ts'
import type { GameText } from '../../locales/types.ts'
import { TitlePanel } from '../title/TitlePanel.tsx'
import './settings-panel.css'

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

  return <TitlePanel aria-labelledby="heading-settings" ref={ref}>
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
      <input type="checkbox" aria-labelledby="label-large-text" onChange={event => {
        document.documentElement.classList.toggle('large-text', event.currentTarget.checked)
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
    <form method="dialog"><button className="menu-button">{text.back}</button></form>
  </TitlePanel>
}
