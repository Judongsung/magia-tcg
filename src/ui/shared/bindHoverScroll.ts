export function bindHoverScroll(anchor: HTMLElement, content: HTMLElement) {
  content.scrollTop = 0

  function scrollContent(event: WheelEvent) {
    if (event.ctrlKey || !event.deltaY) return

    const max = content.scrollHeight - content.clientHeight

    if (event.deltaY > 0 ? content.scrollTop >= max - 1 : content.scrollTop <= 0) return

    const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? content.clientHeight
      : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? parseFloat(getComputedStyle(content).lineHeight) : 1

    event.preventDefault()
    content.scrollTop += event.deltaY * unit
  }

  anchor.addEventListener('wheel', scrollContent, { passive: false })

  return () => anchor.removeEventListener('wheel', scrollContent)
}
