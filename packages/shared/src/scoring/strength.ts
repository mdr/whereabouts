/**
 * Paint weighed by strength, for point answers. By amount alone (strength x
 * area), thin paint over a wide area outweighs the strong paint a player
 * means by it, so each spot counts by a power of its strength.
 *
 * Places painted whole are not weighed so: a dab in the middle of one would
 * then hide any amount of faint paint around it.
 */
import {
  cellArea,
  cellToChildren,
  cellToParent,
  coarserResolution,
  finerResolution,
  getResolution,
  h3Resolution,
  type H3Cell
} from "../h3.ts"
import { cellPoint, coarsenDistribution, type Distribution } from "./scoring.ts"

/**
 * Matched to the average miss's CURVE, as 1 / (CURVE - 1): splitting strength
 * between two far-apart places by how likely each is then scores best.
 */
const STRENGTH_POWER = 2

/** Finer paint is merged first, about 1.4 km along an edge: overlaps are split down to the finest cell, which costs more the finer it is. */
const FINEST_RESOLUTION = h3Resolution(7)

/** The paint with each spot's share of it by its strength to a power, overlapping cells added up first. */
export const weighedByStrength = (painted: Distribution): Distribution => {
  const strengths = new Map<H3Cell, number>()
  for (const { cell, p } of coarsenDistribution(painted, FINEST_RESOLUTION).points)
    if (cell) strengths.set(cell, p / cellArea(cell))

  const above = new Set<H3Cell>()
  for (const cell of strengths.keys()) {
    let ancestor = cell
    while (getResolution(ancestor) > 0) {
      ancestor = cellToParent(ancestor, coarserResolution(getResolution(ancestor)))
      if (above.has(ancestor)) break
      above.add(ancestor)
    }
  }

  const weights: [H3Cell, number][] = []
  let total = 0
  const visit = (cell: H3Cell, under: number): void => {
    const strength = under + (strengths.get(cell) ?? 0)
    if (above.has(cell)) {
      for (const child of cellToChildren(cell, finerResolution(getResolution(cell)))) visit(child, strength)
    } else if (strength > 0) {
      const weight = strength ** STRENGTH_POWER * cellArea(cell)
      weights.push([cell, weight])
      total += weight
    }
  }
  for (const cell of new Set([...strengths.keys()].map((cell) => cellToParent(cell, h3Resolution(0))))) visit(cell, 0)

  return { points: weights.map(([cell, weight]) => cellPoint(cell, weight / total)) }
}
