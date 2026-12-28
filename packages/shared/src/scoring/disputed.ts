/**
 * Paint on an area answer's disputed land counts for nothing: it is taken
 * out, and the rest scaled up to the same total, as if it had never been
 * painted.
 */
import { cellToParent, getResolution, h3Resolution, polygonToCells, type H3Resolution } from "../h3.ts"
import type { OutlineId } from "../ids.ts"
import type { Outline } from "../questions.ts"
import { GridCells } from "./grid-cells.ts"
import { cellPoint, type Distribution, type WeightedPoint } from "./scoring.ts"

export interface DisputedLand {
  outline: OutlineId
  polygons: Outline
}

/**
 * How many levels of a coarse cell's undisputed rest are split all the same:
 * nearness sees it in cells small enough, and no cell becomes millions.
 */
const EVEN_LEVELS = 4

const cached = new Map<string, GridCells>()

const disputedCells = (land: DisputedLand, resolution: H3Resolution): GridCells => {
  const key = `${land.outline}|${resolution}`
  let found = cached.get(key)
  if (!found) {
    const cells = land.polygons.flatMap((polygon) => polygonToCells(polygon, resolution, true))
    found = new GridCells(cells, resolution)
    cached.set(key, found)
  }
  return found
}

/** What of a painted point is off the disputed land: itself, none of it, or, for a coarser cell over the land, the rest of its area. */
const undisputedPart = (point: WeightedPoint, disputed: GridCells): WeightedPoint[] => {
  if (!point.cell) return [point]
  const own = getResolution(point.cell)
  if (own >= disputed.resolution)
    return disputed.within(own === disputed.resolution ? point.cell : cellToParent(point.cell, disputed.resolution))
      ? []
      : [point]
  if (!disputed.within(point.cell)) return [point]
  const kept: WeightedPoint[] = []
  const evenly = h3Resolution(Math.min(disputed.resolution, own + EVEN_LEVELS))
  disputed.share(
    point.cell,
    point.p,
    (cell, mass) => {
      if (!disputed.within(cell)) kept.push(cellPoint(cell, mass))
    },
    evenly
  )
  return kept
}

/**
 * The paint without what lies on the disputed land, judged at `resolution`
 * (the painting resolution). Undefined when nothing else is painted.
 */
export const withoutDisputed = (
  painted: Distribution,
  land: DisputedLand,
  resolution: H3Resolution
): Distribution | undefined => {
  const disputed = disputedCells(land, resolution)
  const kept: WeightedPoint[] = []
  let dropped = false
  for (const point of painted.points) {
    const part = undisputedPart(point, disputed)
    if (part.length !== 1 || part[0] !== point) dropped = true
    kept.push(...part)
  }
  if (!dropped) return painted
  const mass = kept.reduce((sum, point) => sum + point.p, 0)
  if (mass <= 0) return undefined
  const scale = (1 - painted.floor) / mass
  return { points: kept.map((point) => ({ ...point, p: point.p * scale })), floor: painted.floor }
}
