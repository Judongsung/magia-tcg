import './dialog-close-button.css'

export function DialogCloseButton({ label, onClick, disabled }: {
  label: string
  onClick?: () => void
  disabled?: boolean
}) {
  return <button className="dialog-close" type="button" aria-label={label} title={label} disabled={disabled}
    onClick={onClick ?? (event => event.currentTarget.closest('dialog')?.close())} />
}
