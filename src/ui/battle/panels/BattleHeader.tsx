import { useId, type ReactNode } from 'react'
import type { GameText } from '../../../locales/types.ts'
import './battle-menu.css'

export function BattleHeader({ heading, subtitle, headerContent, text, training, autoWin, resultAction, continueFromResult,
  reset, requestLeave, showNavigation }: {
  heading: string
  subtitle?: string
  headerContent?: ReactNode
  text: GameText
  training: boolean
  autoWin: ReactNode
  resultAction: string
  continueFromResult?: () => void
  reset: () => void
  requestLeave: () => void
  showNavigation: boolean
}) {
  const labels = text.battle
  const menuId = useId()
  const title = <>
    <h1>{heading}</h1>
    {subtitle && <span>{subtitle}</span>}
  </>
  const actions = <>
    {autoWin}
    {continueFromResult && <button type="button" onClick={continueFromResult}>{resultAction}</button>}
    {showNavigation && <>
      <button type="button" onClick={reset}>{training ? text.tutorial.restart : labels.resetSample}</button>
      <button type="button" onClick={requestLeave}>{training ? text.tutorial.leave : labels.leaveBoard}</button>
    </>}
  </>

  if (headerContent) return <header className="arena-top">
    <div className="arena-title">
      <i className="arena-emblem" aria-hidden="true">✦</i>
      {title}
    </div>
    <div className="arena-top__content">{headerContent}</div>
    <nav>{actions}</nav>
  </header>

  return <div className="arena-menu">
    <button type="button" className="arena-menu__toggle" popoverTarget={menuId}>{labels.menu}</button>
    <nav id={menuId} className="arena-menu__panel" popover="auto" aria-label={labels.menu}
      onClickCapture={event => {
        if (event.target instanceof Element && event.target.closest('button')) event.currentTarget.hidePopover()
      }}>
      <div className="arena-menu__heading">{title}</div>
      {actions}
    </nav>
  </div>
}
