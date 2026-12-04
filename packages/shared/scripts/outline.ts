// Outline helpers shared by build-regions.ts and build-features.ts: areas,
// the parts of a place that are kept, simplification, and the tolerances.
import { cellArea, cellToLatLng, polygonToCells, UNITS } from "h3-js"
import type { LatLon, LonLat, MultiPolygon, Polygon, Ring } from "../src/geo.ts"
import type { Geometry } from "./natural-earth.ts"
import { regionScoringResolution } from "../src/scoring/regions.ts"

interface LabelProperties {
  LABEL_X: number
  LABEL_Y: number
}

interface Part {
  polygon: Polygon
  area: number
}

/** Islands this big can carry the outline on to land within CHAIN_KM of them; smaller ones only join it. */
const MIN_PART_KM2 = 1500
const CHAIN_KM = 500
const TOLERANCE_FRACTION = 0.2
const SIMPLIFY_DEG = 0.015
/** Countries smaller than this are asked as a point: too small to paint the shape of. */
export const POINT_BELOW_KM2 = 10_000
/**
 * Countries whose kept parts hold less than this share of their land are
 * asked as a point too: their outline would leave out land far from the rest
 * that a player might paint.
 */
export const MIN_KEPT_SHARE = 0.75

const EARTH_RADIUS_KM = 6371
export const distanceKm = ([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): number => {
  const radiansPerDegree = Math.PI / 180
  const haversine =
    Math.sin(((lat2 - lat1) * radiansPerDegree) / 2) ** 2 +
    Math.cos(lat1 * radiansPerDegree) *
      Math.cos(lat2 * radiansPerDegree) *
      Math.sin(((lon2 - lon1) * radiansPerDegree) / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(haversine))
}

/** Closest approach between two polygons' outer rings, by vertices. */
const gapKm = (a: Polygon, b: Polygon): number => {
  let best = Infinity
  for (const vertex of a[0]!) for (const other of b[0]!) best = Math.min(best, distanceKm(vertex, other))
  return best
}

export const cellsOf = (polygon: Polygon, resolution: number): string[] => polygonToCells(polygon, resolution, true)
export const areaOf = (cells: string[]): number => cells.reduce((sum, cell) => sum + cellArea(cell, UNITS.km2), 0)

/** A ring's area on the sphere, km² (the spherical excess, as in d3-geo). */
export const ringAreaKm2 = (ring: Ring): number => {
  const radiansPerDegree = Math.PI / 180
  let sum = 0
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon1, lat1] = ring[i]!
    const [lon2, lat2] = ring[i + 1]!
    sum +=
      (lon2 - lon1) * radiansPerDegree * (2 + Math.sin(lat1 * radiansPerDegree) + Math.sin(lat2 * radiansPerDegree))
  }
  return Math.abs((sum * EARTH_RADIUS_KM * EARTH_RADIUS_KM) / 2)
}

/** Whether [lon, lat] is inside a ring (ray casting, in degrees: fine at island scale). */
const inRing = ([x, y]: LonLat, ring: Ring): boolean => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!
    const [xj, yj] = ring[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
export const onLand = (point: LonLat, polygons: MultiPolygon): boolean =>
  polygons.some(([outer = [], ...holes]) => inRing(point, outer) && !holes.some((hole) => inRing(point, hole)))

/**
 * Where a small country is asked: its label point, unless that is out at sea
 * (São Tomé and Príncipe's lies between its two islands, 70 km from each),
 * then the middle of its largest island. Within LABEL_SLACK_KM of the land
 * counts as on it: the 1:50m outline of Vatican City misses its label point.
 */
const LABEL_SLACK_KM = 5
export const islandAnswer = (properties: LabelProperties, polygons: MultiPolygon): LatLon => {
  const label = { lat: round4(properties.LABEL_Y), lon: round4(properties.LABEL_X) }
  const point: LonLat = [label.lon, label.lat]
  const near = polygons.some((polygon) => polygon[0]!.some((vertex) => distanceKm(point, vertex) <= LABEL_SLACK_KM))
  if (near || onLand(point, polygons)) return label
  const largest = polygons.reduce((a, b) => (polygonAreaKm2(b) > polygonAreaKm2(a) ? b : a))
  const cells = cellsOf(largest, 9)
  const middle = cells.length > 0 ? centroid(cells) : undefined
  if (middle && onLand([middle.lon, middle.lat], [largest])) return middle
  const [lon, lat] = largest[0]![0]!
  return { lat: round4(lat), lon: round4(lon) }
}

/** A polygon's area, km²: its outer ring less its holes. */
export const polygonAreaKm2 = ([outer = [], ...holes]: Polygon): number =>
  ringAreaKm2(outer) - holes.reduce((sum, hole) => sum + ringAreaKm2(hole), 0)

export const polygonsOf = (geometry: Geometry): MultiPolygon =>
  geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates

/**
 * The largest landmass, the islands of at least MIN_PART_KM2 chained to it
 * within chainKm, and every smaller island within chainKm of those. Small
 * islands do not extend the chain, or Bear Island would bring Svalbard into
 * Norway.
 */
export const keptParts = (geometry: Geometry, chainKm = CHAIN_KM): MultiPolygon => {
  const all: Part[] = polygonsOf(geometry).map((polygon) => ({ polygon, area: areaOf(cellsOf(polygon, 6)) }))
  const parts = all.filter((part) => part.area >= MIN_PART_KM2).sort((a, b) => b.area - a.area)
  const largest = all.reduce((a, b) => (b.area > a.area ? b : a))
  if (parts[0] !== largest) parts.unshift(largest)
  const kept = [parts.shift()!]
  // Grow the set: an island joins if it is near any part already kept.
  for (let grew = true; grew;) {
    grew = false
    for (let i = 0; i < parts.length; i++) {
      if (kept.some((keptPart) => gapKm(keptPart.polygon, parts[i]!.polygon) <= chainKm)) {
        kept.push(...parts.splice(i, 1))
        grew = true
        i--
      }
    }
  }
  const big = [...kept]
  const bigPolygons = big.map((part) => part.polygon)
  // Nor may they take an outline across the antimeridian (Fiji's Lau Islands), which would make it a point round.
  const mayCross = crossesAntimeridian(bigPolygons)
  for (const part of all) {
    if (kept.includes(part) || !big.some((keptPart) => gapKm(keptPart.polygon, part.polygon) <= chainKm)) continue
    if (!mayCross && crossesAntimeridian([...bigPolygons, part.polygon])) continue
    kept.push(part)
  }
  return kept.map((part) => part.polygon)
}

/**
 * Whether the parts reach the antimeridian from both sides. Natural Earth
 * splits polygons there, so each part is fine on its own, but the country's
 * outline and framing are not: such countries are asked as a point.
 */
export const crossesAntimeridian = (polygons: MultiPolygon): boolean => {
  const lons = polygons.flatMap((polygon) => polygon[0]!.map(([lon]) => lon))
  return Math.max(...lons) > 179.5 && Math.min(...lons) < -179.5
}

const round4 = (value: number): number => Math.round(value * 1e4) / 1e4

export const centroid = (cells: string[]): LatLon => {
  let x = 0,
    y = 0,
    z = 0
  for (const cell of cells) {
    const [lat, lon] = cellToLatLng(cell)
    const area = cellArea(cell, UNITS.km2)
    const latRadians = (lat * Math.PI) / 180,
      lonRadians = (lon * Math.PI) / 180
    x += area * Math.cos(latRadians) * Math.cos(lonRadians)
    y += area * Math.cos(latRadians) * Math.sin(lonRadians)
    z += area * Math.sin(latRadians)
  }
  return {
    lat: round4((Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI),
    lon: round4((Math.atan2(y, x) * 180) / Math.PI)
  }
}

/** An outline as outlines.json keeps it: each ring simplified to SIMPLIFY_DEG, dropping what vanishes. */
export const simplified = (polygons: MultiPolygon): MultiPolygon =>
  polygons
    .map((polygon) => polygon.map((ring) => simplifyRing(ring, SIMPLIFY_DEG)).filter((ring) => ring !== undefined))
    .filter((polygon) => polygon.length > 0)

/** Douglas-Peucker on a closed ring, in degrees (longitude scaled by cos(lat)). */
export const simplifyRing = (ring: Ring, epsilon: number): Ring | undefined => {
  const cos = Math.cos((ring[0]![1] * Math.PI) / 180)
  const keep = new Uint8Array(ring.length)
  keep[0] = keep[ring.length - 1] = 1
  const stack: [number, number][] = [[0, ring.length - 1]]
  while (stack.length) {
    const [from, to] = stack.pop()!
    const [ax, ay] = [ring[from]![0] * cos, ring[from]![1]]
    const [bx, by] = [ring[to]![0] * cos, ring[to]![1]]
    const length = Math.hypot(bx - ax, by - ay)
    let worst = -1,
      at = -1
    for (let i = from + 1; i < to; i++) {
      const [px, py] = [ring[i]![0] * cos, ring[i]![1]]
      const distance =
        length === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length
      if (distance > worst) {
        worst = distance
        at = i
      }
    }
    if (worst > epsilon) {
      keep[at] = 1
      stack.push([from, at], [at, to])
    }
  }
  const out = ring.filter((_, i) => keep[i]).map(([lon, lat]): LonLat => [round2(lon), round2(lat)])
  // Rounding can repeat a point; a ring needs four positions to stay a polygon.
  const dedup = out.filter((point, i) => i === 0 || point[0] !== out[i - 1]![0] || point[1] !== out[i - 1]![1])
  return dedup.length >= 4 ? dedup : undefined
}

const round2 = (value: number): number => Math.round(value * 100) / 100
export const slug = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "-")
    .replace(/^-|-$/g, "")

/**
 * The tolerance of a country asked as a point, km: POINT_TOLERANCE_FRACTION
 * of its equivalent radius, and at least MIN_POINT_TOLERANCE_KM. A small or
 * scattered country's islands can lie far apart (Kiribati, the Bahamas), so
 * for those it is at least SPREAD_FRACTION of its spread: the greatest distance from the
 * answer to any of its land. Rounded to 5 km. At half the radius, painting
 * the country evenly scores about 890, a tight blob at its centre about 990,
 * and a neighbour's area two radii away about 640.
 */
const POINT_TOLERANCE_FRACTION = 0.5
const SPREAD_FRACTION = 0.25
const MIN_POINT_TOLERANCE_KM = 15
export const pointToleranceKm = (areaKm2: number, spreadKm: number, islands: boolean): number => {
  const tolerance = Math.max(
    POINT_TOLERANCE_FRACTION * Math.sqrt(areaKm2 / Math.PI),
    islands ? SPREAD_FRACTION * spreadKm : 0
  )
  return Math.max(MIN_POINT_TOLERANCE_KM, Math.round(tolerance / 5) * 5)
}

/** A painted place's tolerance, km: TOLERANCE_FRACTION of its equivalent radius, rounded to 5 km. */
export const regionToleranceKm = (areaKm2: number): number =>
  Math.max(5, Math.round((TOLERANCE_FRACTION * Math.sqrt(areaKm2 / Math.PI)) / 5) * 5)

/** Land all within this of its centre is a blob a player clicks: asked as a point, however it is shaped. */
const POINT_WITHIN_KM = 50
/** A spread-out place's tolerance is at least this share of its reach, so covering all of it scores best. */
const REACH_FRACTION = 0.1
/** Any finer would mean zooming right in on small islands to paint them. */
const MIN_SPREAD_TOLERANCE_KM = 10
/** Less land than this, or more of it missed by the scoring cells (atolls smaller than a cell), is too fine to paint. */
const MIN_SPREAD_LAND_KM2 = 200
const MIN_SCORED_SHARE = 0.5

export interface SpreadLand {
  centre: LatLon
  /** km: the furthest its land lies from its centre. */
  reach: number
  tolerance: number
}

/**
 * Whether land too small to paint by its area alone (POINT_BELOW_KM2) is
 * painted anyway: a group of islands or a long island, which a point on one
 * part would score unfairly at the others. Undefined for a point: a compact
 * blob, specks the scoring cells would miss, or land across the antimeridian.
 */
export const spreadLand = (polygons: MultiPolygon): SpreadLand | undefined => {
  if (crossesAntimeridian(polygons)) return undefined
  const centre = centroid(polygons.flatMap((polygon) => cellsOf(polygon, 9)))
  const reach = Math.max(
    ...polygons.flatMap((polygon) => polygon[0]!.map((point) => distanceKm([centre.lon, centre.lat], point)))
  )
  if (reach <= POINT_WITHIN_KM) return undefined
  const land = polygons.reduce((sum, polygon) => sum + polygonAreaKm2(polygon), 0)
  if (land < MIN_SPREAD_LAND_KM2) return undefined
  const tolerance = Math.max(
    MIN_SPREAD_TOLERANCE_KM,
    Math.round(Math.max(TOLERANCE_FRACTION * Math.sqrt(land / Math.PI), REACH_FRACTION * reach) / 5) * 5
  )
  const resolution = regionScoringResolution(tolerance)
  const scored = areaOf(polygons.flatMap((polygon) => cellsOf(polygon, resolution)))
  return scored >= MIN_SCORED_SHARE * land ? { centre, reach, tolerance } : undefined
}
