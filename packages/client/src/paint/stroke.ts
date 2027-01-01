/** The geometry and touch rules of a brush stroke, apart from the map they act on. */
import type { Ms, Px } from "@whereabouts/shared/units"

export interface ScreenPoint {
  x: Px
  y: Px
}

/**
 * Where to stamp as a stroke moves from `from` (the last stamp, if any) to
 * `to`: evenly a quarter of the brush apart (at least 2 px), so a fast drag
 * leaves no gaps and a slow one doesn't pile stamps up.
 */
export const strokePoints = (from: ScreenPoint | undefined, to: ScreenPoint, brushRadius: Px): ScreenPoint[] => {
  if (!from) return [to]
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy)
  const step = Math.max(2, brushRadius / 4)
  const steps = Math.floor(distance / step)
  return Array.from({ length: steps }, (_, i) => {
    const t = ((i + 1) * step) / distance
    return { x: from.x + dx * t, y: from.y + dy * t }
  })
}

export enum TouchStep {
  BEGIN = "BEGIN",
  /** Carry on with the stroke, leaving the new touch out of it. */
  CONTINUE = "CONTINUE",
  /** End the stroke and take its paint back: it was the start of a pinch. */
  ABANDON = "ABANDON",
  IGNORE = "IGNORE"
}

/** How long a finger's stroke has run, and the furthest it has been from where it began. */
export interface StrokeProgress {
  age: Ms
  reach: Px
}

/** A pinch's second finger lands within this of its first. */
export const PINCH_WINDOW: Ms = 250
/** A finger waiting for a pinch's second drifts less than this. */
export const PINCH_DRIFT: Px = 12

/**
 * One finger uses the current tool; two pan and zoom. A pinch starts with a
 * single touch for a moment, so a second finger abandons a stroke that is
 * young or has stayed put. Any other stroke was meant, and the second touch
 * a palm or a thumb: the stroke carries on without it.
 */
export const touchStart = (fingers: number, canPaint: boolean, stroke: StrokeProgress | undefined): TouchStep => {
  if (stroke) return stroke.age >= PINCH_WINDOW && stroke.reach >= PINCH_DRIFT ? TouchStep.CONTINUE : TouchStep.ABANDON
  return fingers === 1 && canPaint ? TouchStep.BEGIN : TouchStep.IGNORE
}
