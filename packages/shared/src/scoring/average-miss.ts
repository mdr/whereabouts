/**
 * The scoring rule: each bit of paint misses the answer by a share from 0 to
 * 1, by its distance in km, and a guess scores by its average miss. Points
 * and painted places share it; a place's distances are from its border
 * (border.ts), and leaving some of it unpainted costs as well (regions.ts).
 * For a point, strong paint counts for more than its amount (strength.ts).
 *
 *   miss = d / (d + HALF_MISS)
 *   nearness = 1 - (average miss) ^ CURVE
 */
import { greatCircleDistance, fromXyz, type LatLon } from "../geo.ts"
import {
  cellArea,
  cellToChildren,
  cellToLatLng,
  finerResolution,
  getResolution,
  h3Resolution,
  type H3Cell
} from "../h3.ts"
import type { Km, Points } from "../units.ts"
import type { Distribution } from "./scoring.ts"

/** Paint this far off misses by a half. */
const HALF_MISS: Km = 500

/**
 * Above 1, a small share of stray paint costs less than its share, so that
 * splitting paint between two rival places about breaks even with betting on
 * one. At 1 it only does so when they are equally likely.
 */
const CURVE = 1.5

/** How far off paint is, from 0 on the answer towards 1 far away. */
export const missAt = (distance: Km): number => distance / (distance + HALF_MISS)

/** How near a guess is, from its average miss: 1 for all of it on the answer, towards 0. */
export const nearnessOf = (averageMiss: number): number => 1 - Math.min(1, Math.max(0, averageMiss)) ** CURVE

/** A cell is split while its radius is over this share of its distance, or of NEAR if that is further. */
export const SPLIT_ABOVE = 0.25
const NEAR: Km = 20
const FINEST_RESOLUTION = h3Resolution(6)

const cellMiss = (cell: H3Cell, answer: LatLon): number => {
  const [lat, lon] = cellToLatLng(cell)
  const distance = greatCircleDistance({ lat, lon }, answer)
  const resolution = getResolution(cell)
  const radius = Math.sqrt(cellArea(cell) / Math.PI)
  if (resolution >= FINEST_RESOLUTION || radius <= SPLIT_ABOVE * Math.max(distance, NEAR)) return missAt(distance)
  let miss = 0
  let total = 0
  for (const child of cellToChildren(cell, finerResolution(resolution))) {
    const area = cellArea(child)
    miss += area * cellMiss(child, answer)
    total += area
  }
  return miss / total
}

/** The paint's average miss from a point. The world floor is left out. */
const averageMiss = (painted: Distribution, answer: LatLon): number => {
  let miss = 0
  let total = 0
  for (const point of painted.points) {
    miss +=
      point.p * (point.cell ? cellMiss(point.cell, answer) : missAt(greatCircleDistance(fromXyz(point.xyz), answer)))
    total += point.p
  }
  return total > 0 ? miss / total : 1
}

/** What the paint scores if the answer is this point. */
export const scorePoint = (painted: Distribution, answer: LatLon): Points =>
  1000 * nearnessOf(averageMiss(painted, answer))
