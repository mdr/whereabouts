/**
 * The grid each question is scored on. Paint is as fine as the brush and zoom
 * lay it; scoring merges what is finer than the grid into it first.
 */
import { edgeLength, h3Resolution, polygonToCells, type H3Cell, type H3Resolution } from "../h3.ts"
import { AnswerType, type Outline } from "../questions.ts"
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

/** The cells whose centres fall inside the outline. */
export const outlineCells = (polygons: Outline, resolution: H3Resolution): H3Cell[] => {
  const cells = new Set<H3Cell>()
  for (const polygon of polygons) for (const cell of polygonToCells(polygon, resolution, true)) cells.add(cell)
  return [...cells]
}

/**
 * A painted place's grid has at least this many cells: a scattered place's
 * tolerance comes from its total land, so its cells could otherwise be wider
 * than its islands.
 */
const MIN_AREA_CELLS = 200

const areaResolutions = new WeakMap<Outline, H3Resolution>()

/** The coarsest resolution, no coarser than the tolerance's, at which the outline has MIN_AREA_CELLS cells. */
const areaResolution = (polygons: Outline, tolerance: Km): H3Resolution => {
  let resolution = areaResolutions.get(polygons)
  if (resolution === undefined) {
    let level: number = resolutionForTolerance(tolerance)
    while (level < 10 && outlineCells(polygons, h3Resolution(level)).length < MIN_AREA_CELLS) level++
    resolution = h3Resolution(level)
    areaResolutions.set(polygons, resolution)
  }
  return resolution
}

interface PointGrid {
  type: AnswerType.POINT
  tolerance: Km
}

interface AreaGrid {
  type: AnswerType.AREA
  tolerance: Km
  polygons: Outline
}

/** What sizes a question's grid. */
export type GridAnswer = PointGrid | AreaGrid

export const scoringResolution = (answer: GridAnswer): H3Resolution => {
  if (answer.type === AnswerType.AREA) return areaResolution(answer.polygons, answer.tolerance)
  const resolution = resolutionForTolerance(answer.tolerance)
  return resolution < POINT_RESOLUTION ? POINT_RESOLUTION : resolution
}

/** The paint as it is scored: cells finer than the question's grid merged into it. */
export const onGrid = (painted: Distribution, answer: GridAnswer): Distribution =>
  coarsenDistribution(painted, scoringResolution(answer))
