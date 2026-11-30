import type { ComponentPropsWithRef } from 'react'
import { useBackdropDismiss } from '../shared/useBackdropDismiss.ts'

export function TitlePanel({ className, ...props }: ComponentPropsWithRef<'dialog'>) {
  const backdrop = useBackdropDismiss()

  return <dialog {...props} {...backdrop.bindings} className={className ? `title-panel ${className}` : 'title-panel'} />
}
