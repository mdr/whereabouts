/** The speed bonus: a painted guess's score is multiplied by how soon it was locked in. */
import type { Ms } from "../units.ts"

/** The multiplier for locking in straight away. */
export const MOST_SPEED_FACTOR = 1.5
/** Time to read the question, and for the lock-in to reach the server, before the bonus starts falling. */
export const SPEED_GRACE: Ms = 3000

/**
 * The multiplier for locking in `after` the start of a round `roundLength`
 * long: the most until the grace is up, then falling evenly to 1 at the
 * deadline. In hundredths, so the reveal's sum adds up.
 */
export const speedFactor = (after: Ms, roundLength: Ms): number => {
  const share = Math.min(Math.max((after - SPEED_GRACE) / (roundLength - SPEED_GRACE), 0), 1)
  return Math.round((MOST_SPEED_FACTOR - (MOST_SPEED_FACTOR - 1) * share) * 100) / 100
}
