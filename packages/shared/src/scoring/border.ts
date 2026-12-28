/** How near paint off a painted place is to it, in km from its border. */
import { EARTH_RADIUS, greatCircleDistance, toXyz, type LatLon, type Xyz } from "../geo.ts"
import {
  cellArea,
  cellToChildren,
  cellToLatLng,
  cellToParent,
  finerResolution,
  getResolution,
  h3Resolution,
  type H3Cell
} from "../h3.ts"
import type { OutlineId } from "../ids.ts"
import { POINT_SCALE, type Outline } from "../questions.ts"
import type { Km } from "../units.ts"

/** Gaussian widths, weighted equally: the point rule's, so a miss fades alike for both. */
const WIDTHS: readonly Km[] = [POINT_SCALE, 4 * POINT_SCALE, 16 * POINT_SCALE]

/** The credit for paint this far from the border: 1 at it, falling to 0. The same for every place, whatever its size. */
export const borderCredit = (distance: Km): number =>
  WIDTHS.reduce((sum, width) => sum + 2 ** -((distance / width) ** 2), 0) / WIDTHS.length

/** Distances are to points this far apart along the border: close against the narrowest width. */
const POINT_SPACING: Km = 20

/** Paint is judged in cells no finer than this, about 26 km along an edge. */
const FINEST_RESOLUTION = h3Resolution(4)

/** A cell is split while its radius is over this share of its distance, or of the narrowest width if that is further. */
const SPLIT_ABOVE = 0.25

/**
 * Points along a ring. Its long edges are straight in latitude and longitude
 * (the 49th parallel), so points are added along them as such.
 */
const ringPoints = (ring: readonly (readonly [number, number])[]): Xyz[] => {
  const points: Xyz[] = []
  let last: LatLon | undefined = undefined
  let since: Km = 0
  for (const [lon, lat] of ring) {
    const vertex: LatLon = { lat, lon }
    if (last === undefined) points.push(toXyz(vertex))
    else {
      const length = greatCircleDistance(last, vertex)
      const steps = Math.ceil(length / POINT_SPACING)
      since += length
      if (steps > 1) {
        for (let step = 1; step <= steps; step++)
          points.push(
            toXyz({
              lat: last.lat + ((lat - last.lat) * step) / steps,
              lon: last.lon + ((lon - last.lon) * step) / steps
            })
          )
        since = 0
      } else if (since >= POINT_SPACING) {
        points.push(toXyz(vertex))
        since = 0
      }
    }
    last = vertex
  }
  return points
}

const borders = new Map<OutlineId, Float64Array>()

/** The border's points, flat: x, y, z of each in turn. */
const borderOf = (outline: OutlineId, polygons: Outline): Float64Array => {
  let border = borders.get(outline)
  if (!border) {
    border = Float64Array.from(polygons.flatMap((polygon) => polygon.flatMap((ring) => ringPoints(ring).flat())))
    borders.set(outline, border)
  }
  return border
}

const distanceTo = (border: Float64Array, [x, y, z]: Xyz): Km => {
  let nearest = Infinity
  for (let i = 0; i < border.length; i += 3) {
    const dx = border[i]! - x
    const dy = border[i + 1]! - y
    const dz = border[i + 2]! - z
    const distanceSq = dx * dx + dy * dy + dz * dz
    if (distanceSq < nearest) nearest = distanceSq
  }
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(nearest) / (2 * EARTH_RADIUS)))
}

const cellCredit = (border: Float64Array, cell: H3Cell): number => {
  const [lat, lon] = cellToLatLng(cell)
  const distance = distanceTo(border, toXyz({ lat, lon }))
  const resolution = getResolution(cell)
  const area = cellArea(cell)
  const radius = Math.sqrt(area / Math.PI)
  if (resolution >= FINEST_RESOLUTION || radius <= SPLIT_ABOVE * Math.max(distance, POINT_SCALE))
    return borderCredit(distance)
  let credit = 0
  let total = 0
  for (const child of cellToChildren(cell, finerResolution(resolution))) {
    const childArea = cellArea(child)
    credit += childArea * cellCredit(border, child)
    total += childArea
  }
  return credit / total
}

/** The credit for paint off a place, each cell's mass counted by how near the border it is. */
export const offPlaceCredit = (
  paint: Iterable<[H3Cell, number]>,
  { outline, polygons }: { outline: OutlineId; polygons: Outline }
): number => {
  const merged = new Map<H3Cell, number>()
  for (const [cell, mass] of paint) {
    const judged = getResolution(cell) > FINEST_RESOLUTION ? cellToParent(cell, FINEST_RESOLUTION) : cell
    merged.set(judged, (merged.get(judged) ?? 0) + mass)
  }
  const border = borderOf(outline, polygons)
  let credit = 0
  for (const [cell, mass] of merged) credit += mass * cellCredit(border, cell)
  return credit
}
