/**
 * Hints: a band of latitude or longitude the answer lies in. A band narrows
 * one direction only, so a player still has to know where along it to look.
 * An area's band holds the whole area, so trimming to it keeps every part.
 */
import { z } from "zod"
import { kmToDegrees, toRadians, wrapLongitude, type LatLon, type MultiPolygon } from "./geo.ts"
import { cellBoundaryLatLng, cellToLatLng, h3Resolution, type H3Cell } from "./h3.ts"
import { keepCells } from "./paint/land.ts"
import type { Degrees, Km } from "./units.ts"

export enum HintAxis {
  LATITUDE = "LATITUDE",
  LONGITUDE = "LONGITUDE"
}
export const HintAxisSchema = z.enum(HintAxis)

/**
 * A longitude band that crosses 180° has `from` greater than `to`.
 */
export interface HintBand {
  axis: HintAxis
  from: Degrees
  to: Degrees
}

const FINEST_RESOLUTION = h3Resolution(15)

/** Hints a host may allow per game. */
export const MAX_HINTS = 3
export const DEFAULT_HINTS = 1

/** A band's width, in the round's tolerances. */
export const HINT_WIDTH_TOLERANCES = 10
/**
 * The widest a band gets, in km. Ten tolerances of a remote island (800 km)
 * would span a third of the Pacific; a band along one axis still spreads
 * paint too thin to score well at this width.
 */
export const MAX_HINT_WIDTH: Km = 3000
/** The answer is never in this outer share of the band at either edge. */
const EDGE = 0.15
/** A longitude band near a pole would otherwise span most of the world. */
const MAX_LONGITUDE_SPAN: Degrees = 120

/**
 * What an answer covers along one axis: its point, or an area from edge to
 * edge. A longitude stretch across 180° has `from` greater than `to`.
 */
export interface Stretch {
  from: Degrees
  to: Degrees
}

/** An area's stretch along `axis`; along longitude, the shortest way round that takes in every point. */
export const stretchOf = (outline: MultiPolygon, axis: HintAxis): Stretch => {
  const points = outline.flatMap((polygon) => polygon[0]!)
  if (axis === HintAxis.LATITUDE) {
    const lats = points.map(([, lat]) => lat)
    return { from: Math.min(...lats), to: Math.max(...lats) }
  }
  // The stretch is the circle less its widest gap between neighbouring longitudes.
  const lons = [...new Set(points.map(([lon]) => wrapLongitude(lon)))].sort((a, b) => a - b)
  let gapAfter = lons.length - 1
  let widest = lons[0]! + 360 - lons.at(-1)!
  for (let i = 0; i < lons.length - 1; i++) {
    const gap = lons[i + 1]! - lons[i]!
    if (gap > widest) [widest, gapAfter] = [gap, i]
  }
  return { from: lons[(gapAfter + 1) % lons.length]!, to: lons[gapAfter]! }
}

/**
 * A band's width and start: `width`, or just wide enough to hold all of the
 * stretch, kept off the edges only as far as the room left allows.
 */
const place = (
  stretch: Degrees,
  start: Degrees,
  width: Degrees,
  most: Degrees,
  unit: number
): [width: Degrees, from: Degrees] => {
  const wide = Math.max(stretch, Math.min(width, most))
  const margin = Math.min(EDGE * wide, (wide - stretch) / 2)
  return [wide, start - margin - unit * (wide - stretch - 2 * margin)]
}

/**
 * The band of `axis` around `answer`, with the answer (all of `stretch`, for
 * an area) at a place set by `unit` (0 to 1) away from the edges. Edges are
 * rounded outwards to whole degrees, or tenths for a narrow band, so the
 * labels are the band.
 */
export const hintBand = (
  answer: LatLon,
  tolerance: Km,
  axis: HintAxis,
  unit: number,
  stretch: Stretch = {
    from: axis === HintAxis.LATITUDE ? answer.lat : answer.lon,
    to: axis === HintAxis.LATITUDE ? answer.lat : answer.lon
  }
): HintBand => {
  const span = kmToDegrees(Math.min(HINT_WIDTH_TOLERANCES * tolerance, MAX_HINT_WIDTH))
  if (axis === HintAxis.LATITUDE) {
    const [width, placed] = place(stretch.to - stretch.from, stretch.from, Math.min(span, 180), 180, unit)
    const from = Math.min(Math.max(placed, -90), 90 - width)
    const step = width < 5 ? 0.1 : 1
    return { axis, from: Math.max(-90, floorTo(from, step)), to: Math.min(90, ceilTo(from + width, step)) }
  }
  const longitudes = (((stretch.to - stretch.from) % 360) + 360) % 360
  const base = Math.min(span / Math.cos(toRadians(answer.lat)), MAX_LONGITUDE_SPAN)
  const [width, from] = place(longitudes, stretch.from, base, 359, unit)
  const step = width < 5 ? 0.1 : 1
  return { axis, from: wrapLongitude(floorTo(from, step)), to: wrapLongitude(ceilTo(from + width, step)) }
}

/** Whether a point lies in the band. */
export const inHintBand = (band: HintBand, point: LatLon): boolean => {
  if (band.axis === HintAxis.LATITUDE) return point.lat >= band.from && point.lat <= band.to
  return band.from <= band.to
    ? point.lon >= band.from && point.lon <= band.to
    : point.lon >= band.from || point.lon <= band.to
}

/** The paint without its cells wholly outside the band, split at the band's edges (see keepCells). */
export const trimToHint = (cells: ReadonlyMap<H3Cell, number>, band: HintBand): Map<H3Cell, number> => {
  const meetsBand = (cell: H3Cell): boolean => cellMeetsBand(cell, band)
  return keepCells(cells, { meets: meetsBand, keeps: meetsBand }, FINEST_RESOLUTION)
}

const cellMeetsBand = (cell: H3Cell, band: HintBand): boolean => {
  const corners = cellBoundaryLatLng(cell)
  if (band.axis === HintAxis.LATITUDE) {
    const lats = corners.map(([lat]) => lat)
    return Math.max(...lats) >= band.from && Math.min(...lats) <= band.to
  }
  // Corner longitudes taken around the centre, so a cell across 180° stays one span.
  const [, centre] = cellToLatLng(cell)
  const lons = corners.map(([, lon]) => centre + wrapLongitude(lon - centre))
  const lowest = Math.min(...lons)
  const highest = Math.max(...lons)
  const to = band.to < band.from ? band.to + 360 : band.to
  return [-360, 0, 360].some((shift) => highest + shift >= band.from && lowest + shift <= to)
}

/** "Between 23°N and 37°N", "Between 170°E and 165°W". */
export const describeHint = (band: HintBand): string => {
  const [positive, negative] = band.axis === HintAxis.LATITUDE ? ["N", "S"] : ["E", "W"]
  const describe = (degrees: Degrees): string => {
    const magnitude = Math.abs(Math.round(degrees * 10) / 10)
    return magnitude === 0 || magnitude === 180 ? `${magnitude}°` : `${magnitude}°${degrees > 0 ? positive : negative}`
  }
  return `Between ${describe(band.from)} and ${describe(band.to)}`
}

/** A number from 0 to 1 that depends only on its inputs (mulberry32). */
export const seededUnit = (...parts: number[]): number => {
  let state = parts.reduce((hash, part) => Math.imul(hash ^ part, 0x9e3779b1) >>> 0, 0x6d2b79f5)
  state = Math.imul(state ^ (state >>> 15), state | 1)
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61)
  return ((state ^ (state >>> 14)) >>> 0) / 4294967296
}

/** Outwards past a hair of float error, so an area's extreme point is never left just outside. */
const ROUNDING_SLACK = 1e-9
const floorTo = (value: Degrees, step: Degrees): Degrees =>
  Math.round(Math.floor(value / step - ROUNDING_SLACK) * step * 10) / 10
const ceilTo = (value: Degrees, step: Degrees): Degrees =>
  Math.round(Math.ceil(value / step + ROUNDING_SLACK) * step * 10) / 10
