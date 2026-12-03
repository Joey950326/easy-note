import { useEffect, useRef, type PointerEvent } from 'react'

type ResizeDrag = {
  id: number
  shell: HTMLElement
  panel: HTMLElement
  startX: number
  startWidth: number
  nextWidth: number
  frame: number | null
}

const widthProperty = '--en-side-width'

export function VideoContentResizeHandle({ label, onResize }: { readonly label: string; readonly onResize: (width: number) => void }) {
  const active = useRef<ResizeDrag | null>(null)

  function stopResize() {
    const drag = active.current
    if (!drag) return
    active.current = null
    if (drag.frame !== null) cancelAnimationFrame(drag.frame)
    drag.shell.style.removeProperty(widthProperty)
  }

  useEffect(() => stopResize, [])

  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || active.current) return
    const panel = event.currentTarget.parentElement
    const shell = panel?.parentElement
    if (!panel || !shell) return
    const width = panel.getBoundingClientRect().width
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    active.current = { id: event.pointerId, shell, panel, startX: event.clientX, startWidth: width, nextWidth: width, frame: null }
  }

  function moveResize(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current
    if (!drag || drag.id !== event.pointerId) return
    drag.nextWidth = drag.startWidth + drag.startX - event.clientX
    if (drag.frame !== null) return
    drag.frame = requestAnimationFrame(() => {
      drag.frame = null
      drag.shell.style.setProperty(widthProperty, `${drag.nextWidth}px`)
    })
  }

  function finishResize(event: PointerEvent<HTMLDivElement>) {
    const drag = active.current
    if (!drag || drag.id !== event.pointerId) return
    if (event.currentTarget.getClientRects().length) {
      drag.shell.style.setProperty(widthProperty, `${drag.startWidth + drag.startX - event.clientX}px`)
      // Save the width after CSS applies its bounds, not the mouse overshoot.
      onResize(drag.panel.getBoundingClientRect().width)
    }
    stopResize()
  }

  function cancelResize(event: PointerEvent<HTMLDivElement>) {
    if (active.current?.id === event.pointerId) stopResize()
  }

  return <div
    className="video-content-resize-handle"
    role="separator"
    aria-orientation="vertical"
    aria-label={label}
    title={label}
    onPointerDown={startResize}
    onPointerMove={moveResize}
    onPointerUp={finishResize}
    onPointerCancel={cancelResize}
    onLostPointerCapture={cancelResize}
  />
}
