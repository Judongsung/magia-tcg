import { createContext, useContext, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import '../card-workshop.css'

const PreviewTarget = createContext<HTMLDivElement | null>(null)

export function WorkshopLayout({ rail, children, inert }: { rail: ReactNode; children: ReactNode; inert?: boolean }) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)

  return <div className="card-workshop__layout" inert={inert}>
    <div className="card-workshop__rail">
      <div className="card-workshop__preview-slot" ref={setTarget} />
      {rail}
    </div>
    <PreviewTarget value={target}>{children}</PreviewTarget>
  </div>
}

// The editor owns the live artwork and export refs even when the preview is in the rail.
export function WorkshopPreview({ children, previewRef }: { children: ReactNode; previewRef?: Ref<HTMLDivElement> }) {
  const target = useContext(PreviewTarget)

  return target && createPortal(<div className="card-workshop__preview" ref={previewRef}>{children}</div>, target)
}
