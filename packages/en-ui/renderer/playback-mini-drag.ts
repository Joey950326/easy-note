import { useLayoutEffect, useRef, type PointerEvent } from 'react'

type Point = { x: number; y: number }
type Bounds = { left: number; top: number; maxX: number; maxY: number }

function dragBounds(element: HTMLElement): Bounds {
  return {
    left: element.offsetLeft,
    top: element.offsetTop,
    maxX: window.innerWidth - element.offsetWidth,
    maxY: window.innerHeight - element.offsetHeight,
  }
}

function clamp(value: number, max: number) {
  return Math.max(0, Math.min(value, max))
}

export function usePlaybackMiniDrag(active: boolean) {
  const ref = useRef<HTMLElement>(null)
  const position = useRef<Point | null>(null)
  const drag = useRef<{ id: number; pointer: Point; origin: Point; bounds: Bounds } | null>(null)
  const frame = useRef<number | null>(null)

  function draw(point: Point, bounds: Bounds) {
    const x = clamp(point.x, bounds.maxX)
    const y = clamp(point.y, bounds.maxY)
    if (ref.current) ref.current.style.translate = `${x - bounds.left}px ${y - bounds.top}px`
  }

  useLayoutEffect(() => {
    if (!active) {
      if (ref.current) ref.current.style.translate = ''
      return
    }
    function updatePlacement() {
      if (!ref.current || !position.current) return
      const bounds = dragBounds(ref.current)
      if (drag.current) drag.current.bounds = bounds
      draw(position.current, bounds)
    }
    updatePlacement()
    window.addEventListener('resize', updatePlacement)
    return () => {
      window.removeEventListener('resize', updatePlacement)
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
      drag.current = null
    }
  }, [active])

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!ref.current || drag.current || event.button !== 0 || !event.isPrimary) return
    const bounds = dragBounds(ref.current)
    const previous = position.current ?? { x: bounds.left, y: bounds.top }
    drag.current = {
      id: event.pointerId,
      pointer: { x: event.clientX, y: event.clientY },
      origin: { x: clamp(previous.x, bounds.maxX), y: clamp(previous.y, bounds.maxY) },
      bounds,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    position.current = {
      x: clamp(current.origin.x + event.clientX - current.pointer.x, current.bounds.maxX),
      y: clamp(current.origin.y + event.clientY - current.pointer.y, current.bounds.maxY),
    }
    if (frame.current !== null) return
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      if (position.current) draw(position.current, current.bounds)
    })
  }

  function onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }

  return { ref, handle: { onPointerDown, onPointerMove, onLostPointerCapture } }
}
