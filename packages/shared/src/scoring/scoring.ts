/** A guess as scoring sees it: painted cells and each one's share of the paint. The rule itself is in average-miss.ts. */
import { cellToLatLng, cellToParent, getResolution, type H3Cell, type H3Resolution } from "../h3.ts"
import { toXyz, type Xyz } from "../geo.ts"
import type { Degrees, Points, SquareKm } from "../units.ts"

export interface WeightedPoint {
  xyz: Xyz
  /** Share of the paint. A distribution's sum to 1. */
  p: number
  /** The painted cell the share is spread over; without one it is all at the point. */
  cell?: H3Cell
}

export interface Distribution {
  /** None for nothing painted. */
  points: WeightedPoint[]
}

/**
 * What a pass scores: Done with nothing painted, or a blank map when the clock
 * runs out. More than paint over most of the world or a confident guess on the
 * wrong continent, less than knowing roughly which part of the world it is in.
 */
export const PASS_SCORE: { score: Points } = { score: 200 }

/**
 * Merge painted cells finer than `resolution` into their parents at `resolution`, keeping
 * their mass; coarser cells are left alone. Fine cells differ little in how
 * far off they are, so this changes scores only slightly while cutting the work.
 */
export const coarsenDistribution = (painted: Distribution, resolution: H3Resolution): Distribution => {
  const merged = new Map<H3Cell, number>()
  const points: WeightedPoint[] = []
  for (const point of painted.points) {
    if (!point.cell || getResolution(point.cell) <= resolution) points.push(point)
    else {
      const parent = cellToParent(point.cell, resolution)
      merged.set(parent, (merged.get(parent) ?? 0) + point.p)
    }
  }
  for (const [cell, mass] of merged) points.push(cellPoint(cell, mass))
  return { points }
}

/** A painted cell's mass. */
export const cellPoint = (cell: H3Cell, p: number): WeightedPoint => {
  const [lat, lon] = cellToLatLng(cell)
  return { xyz: toXyz({ lat, lon }), p, cell }
}

/**
 * Build a normalised Distribution from raw painted cells. `intensity` is paint
 * density and `area` the cell's real area, so mass is proportional to both.
 */
export const buildDistribution = (
  cells: Iterable<{ lat: Degrees; lon: Degrees; intensity: number; area: SquareKm; h3?: H3Cell }>
): Distribution => {
  const raw: { xyz: Xyz; weight: number; cell?: H3Cell }[] = []
  let total = 0
  for (const cell of cells) {
    if (cell.intensity <= 0) continue
    const weight = cell.intensity * cell.area
    total += weight
    raw.push({ xyz: toXyz(cell), weight, cell: cell.h3 })
  }
  return { points: raw.map(({ xyz, weight, cell }) => ({ xyz, p: weight / total, cell })) }
}
