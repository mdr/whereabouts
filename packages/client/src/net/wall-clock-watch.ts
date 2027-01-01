import type { Ms } from "@whereabouts/shared/units"

/** Smaller moves are the operating system nudging its clock along. */
const STEP: Ms = 500

/**
 * Notices this device's wall clock being set. A sleep looks the same where
 * the monotonic clock stops for it: a step forward by its length.
 */
export class WallClockWatch {
  private gap: Ms | undefined = undefined

  /** How far the wall clock has stepped since the last call, if it has. */
  step(): Ms | undefined {
    const gap = Date.now() - performance.now()
    const moved = this.gap === undefined ? 0 : Math.round(gap - this.gap)
    this.gap = gap
    return Math.abs(moved) >= STEP ? moved : undefined
  }
}
