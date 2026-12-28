/**
 * The grid each question is scored on. Paint is as fine as the brush and zoom
 * lay it; scoring merges what is finer than the grid into it first.
 */
import { edgeLength, h3Resolution, type H3Resolution } from "../h3.ts"
import { AnswerType } from "../questions.ts"
import type { Km, SquareKm } from "../units.ts"
import { coarsenDistribution, type Distribution } from "./scoring.ts"

export const resolutionForTolerance = (tolerance: Km): H3Resolution => {
  const target = tolerance / 4
  for (let resolution = 0; resolution <= 10; resolution++) {
    if (edgeLength(h3Resolution(resolution)) <= target) return h3Resolution(Math.max(1, resolution))
  }
  return h3Resolution(10)
}

/** A painted place's tolerance as a share of its equivalent radius, sqrt(area / pi). */
export const TOLERANCE_FRACTION = 0.2

/** A painted place's tolerance, from its area, rounded to 5 km. */
export const regionToleranceKm = (area: SquareKm): Km =>
  Math.max(5, Math.round((TOLERANCE_FRACTION * Math.sqrt(area / Math.PI)) / 5) * 5)

/**
 * A point's tolerance is generous, so cells sized from it alone could be
 * wider than a small country: a point's cells are at least this fine.
 */
const POINT_RESOLUTION = h3Resolution(5)

/** What sizes a question's grid: its kind of answer and its tolerance. */
export interface GridAnswer {
  type: AnswerType
  tolerance: Km
}

export const scoringResolution = ({ type, tolerance }: GridAnswer): H3Resolution => {
  const resolution = resolutionForTolerance(tolerance)
  return type === AnswerType.POINT && resolution < POINT_RESOLUTION ? POINT_RESOLUTION : resolution
}

/** The paint as it is scored: cells finer than the question's grid merged into it. */
export const onGrid = (painted: Distribution, answer: GridAnswer): Distribution =>
  coarsenDistribution(painted, scoringResolution(answer))
