/**
 * Sparse paint layer on H3 hexagons, at mixed resolutions.
 *
 * Cells are near-equal-area within a resolution, so intensity is a density and
 * converts to probability mass with only a per-cell area factor. Each brush
 * stroke picks the coarsest resolution that still fits a few cells across the
 * brush, but no finer than the caller's smallest spacing (a few screen pixels,
 * on the map). Painting a continent at world zoom writes a few hundred large
 * cells rather than tens of thousands of tiny ones, and the cost of a stamp is
 * roughly constant whatever the zoom. No question limits it: scoring merges
 * paint onto its own grid (scoring/scoring-grid.ts).
 *
 * Densities at different resolutions simply add where they overlap. Erasing
 * splits any coarser cell that straddles the brush edge into its children
 * first, so only the part under the brush is removed.
 */
import {
  cellArea,
  cellBoundaryLonLat,
  cellToChildren,
  cellToLatLng,
  cellToParent,
  edgeLength,
  getResolution,
  gridDisk,
  gridDiskDistances,
  gridDistance,
  latLngToCell,
  cellEntries,
  coarserResolution,
  finerResolution,
  h3Resolution,
  type H3Cell,
  type H3Resolution
} from "../h3.ts"
import { chordDistanceSq, toXyz, type LatLon, type Ring } from "../geo.ts"
import { unwrapAntimeridian } from "./cell-outline.ts"
import type { Degrees, Km, SquareKm } from "../units.ts"

/** Cells across the brush radius a stamp aims for; sets the stamp resolution. */
const TARGET_RINGS = 5
/** Safety cap on rings per stamp; unreachable in practice now that the resolution adapts. */
const MAX_RINGS = 40
const FINEST_RESOLUTION = h3Resolution(15)

/** Centre-to-centre distance between neighbouring cells. */
export const cellSpacing = (resolution: H3Resolution): Km => edgeLength(resolution) * Math.sqrt(3)

export interface PaintCell {
  lat: Degrees
  lon: Degrees
  intensity: number
  area: SquareKm
  /** H3 index, so scoring can refine a coarse cell where precision matters. */
  h3: H3Cell
}

export interface StampResult {
  /** Resolution the stamp was written at. */
  resolution: H3Resolution
  rings: number
  /** Cells touched. */
  cells: number
}

const EPSILON = 1e-4

/** Grid distance, or undefined where H3 cannot compute one (across pentagons or far apart). */
const safeGridDistance = (a: H3Cell, b: H3Cell): number | undefined => {
  try {
    const distance = gridDistance(a, b)
    return Number.isFinite(distance) && distance >= 0 ? distance : undefined
  } catch {
    return undefined
  }
}
/** Circumradius of a hexagon from its area, with a margin for H3's distortion. */
const CIRCUMRADIUS_FACTOR = 1.1 * Math.sqrt(2 / (3 * Math.sqrt(3)))

export class PaintLayer {
  readonly cells = new Map<H3Cell, number>()
  private boundaryCache = new Map<H3Cell, Ring>()
  private areaCache = new Map<H3Cell, SquareKm>()
  private centreCache = new Map<H3Cell, LatLon>()
  /** Incremented on every change; cheap dirty-check for renderers. */
  version = 0

  /**
   * The coarsest resolution that still puts about TARGET_RINGS cells across the
   * brush radius, made coarser while its cells are closer than `minSpacing`.
   */
  stampResolution(radius: Km, minSpacing: Km = 0): H3Resolution {
    let resolution = h3Resolution(0)
    while (resolution < FINEST_RESOLUTION && cellSpacing(resolution) > radius / TARGET_RINGS)
      resolution = finerResolution(resolution)
    while (resolution > 0 && cellSpacing(resolution) < minSpacing) resolution = coarserResolution(resolution)
    return resolution
  }

  /**
   * How a stamp of this radius would be laid out. A brush smaller than half a
   * cell is a single cell (zero rings).
   */
  stampPlan(radius: Km, minSpacing: Km = 0): { resolution: H3Resolution; rings: number } {
    const resolution = this.stampResolution(radius, minSpacing)
    const rings = Math.min(MAX_RINGS, Math.max(0, Math.round(radius / cellSpacing(resolution))))
    return { resolution, rings }
  }

  /** The cells a stamp of this radius at `at` would touch, for previewing its footprint. */
  stampCells(at: LatLon, radius: Km, minSpacing: Km = 0): H3Cell[] {
    const { resolution, rings } = this.stampPlan(radius, minSpacing)
    return gridDisk(latLngToCell(at.lat, at.lon, resolution), rings)
  }

  /**
   * Apply a soft (Gaussian) brush centred on `at`. `strength` is the intensity
   * added at the centre; the edge ring receives about a tenth of that.
   * Negative strength erases (see `erase`).
   */
  stamp(at: LatLon, radius: Km, strength: number, minSpacing: Km = 0): StampResult {
    if (strength < 0) return this.erase(at, radius, -strength, minSpacing)
    const { resolution, rings } = this.stampPlan(radius, minSpacing)
    const centre = latLngToCell(at.lat, at.lon, resolution)
    const byDistance = gridDiskDistances(centre, rings)
    const denominator = (rings + 0.5) * (rings + 0.5)
    let count = 0
    byDistance.forEach((cellsAtDistance, distance) => {
      const weight = strength * Math.exp((-Math.LN10 * distance * distance) / denominator)
      for (const cell of cellsAtDistance) {
        this.add(cell, weight)
        count++
      }
    })
    this.version++
    return { resolution, rings, cells: count }
  }

  /**
   * Remove paint under a soft brush. Works on whatever cells are stored:
   * cells at or finer than the brush's own resolution, or wholly inside the
   * brush, are reduced by the falloff at their centre; coarser cells that
   * straddle the brush edge are split into children first, one level at a
   * time, so paint outside the brush survives. Density is conserved by the
   * split, and only cells touching the brush are ever split.
   */
  erase(at: LatLon, radius: Km, strength: number, minSpacing: Km = 0): StampResult {
    const { resolution: eraseResolution, rings } = this.stampPlan(radius, minSpacing)
    const spacing = cellSpacing(eraseResolution)
    const reach = (rings + 0.5) * spacing
    const denominator = (rings + 0.5) * (rings + 0.5)
    const centreCell = latLngToCell(at.lat, at.lon, eraseResolution)
    const centre = toXyz(at)
    const queue = [...this.cells.keys()]
    let touched = 0
    while (queue.length) {
      const cell = queue.pop()!
      const intensity = this.cells.get(cell)
      if (intensity === undefined) continue
      const distance = Math.sqrt(chordDistanceSq(centre, toXyz(this.centre(cell))))
      const circumradius = CIRCUMRADIUS_FACTOR * Math.sqrt(this.area(cell))
      if (distance - circumradius > reach) continue // clear of the brush
      const cellResolution = getResolution(cell)
      if (cellResolution === eraseResolution) {
        // Same grid as the stamp: mirror its ring weights exactly, so an
        // erase over a stamp of the same size cancels it.
        const ring = safeGridDistance(centreCell, cell)
        if (ring === undefined || ring > rings) continue
        this.add(cell, -strength * Math.exp((-Math.LN10 * ring * ring) / denominator))
        touched++
        continue
      }
      if (cellResolution > eraseResolution || distance + circumradius <= reach) {
        const ring = distance / spacing
        this.add(cell, -strength * Math.exp((-Math.LN10 * ring * ring) / denominator))
        touched++
        continue
      }
      // Straddles the edge and is coarser than the brush: refine one level.
      this.cells.delete(cell)
      for (const child of cellToChildren(cell, finerResolution(cellResolution))) {
        this.cells.set(child, intensity)
        queue.push(child)
      }
    }
    this.version++
    return { resolution: eraseResolution, rings, cells: touched }
  }

  /** Add an even coat of `v` over these cells (a Fill: disjoint). */
  addCoat(cells: readonly H3Cell[], intensity: number): void {
    for (const cell of cells) this.add(cell, intensity)
    this.version++
  }

  /**
   * Take back a coat laid with addCoat. Where the eraser or Trim sea has
   * since split one of its cells (so it is gone), the coat comes off the
   * pieces instead; finer paint inside a cell still there is left alone.
   */
  removeCoat(cells: readonly H3Cell[], intensity: number): void {
    const split = new Set<H3Cell>()
    for (const cell of cells) {
      if (this.cells.has(cell)) this.add(cell, -intensity)
      else split.add(cell)
    }
    if (split.size > 0) {
      const resolutions = [...new Set([...split].map(getResolution))]
      for (const cell of [...this.cells.keys()]) {
        const resolution = getResolution(cell)
        if (
          resolutions.some(
            (splitResolution) => splitResolution < resolution && split.has(cellToParent(cell, splitResolution))
          )
        )
          this.add(cell, -intensity)
      }
    }
    this.version++
  }

  private add(cell: H3Cell, weight: number): void {
    const current = this.cells.get(cell) ?? 0
    const next = current + weight
    if (next <= EPSILON) this.cells.delete(cell)
    else this.cells.set(cell, next)
  }

  clear(): void {
    this.cells.clear()
    this.version++
  }

  get isEmpty(): boolean {
    return this.cells.size === 0
  }

  /** Replace every cell at once (undo/redo). */
  replaceCells(cells: Map<H3Cell, number>): void {
    this.cells.clear()
    for (const [cell, intensity] of cells) this.cells.set(cell, intensity)
    this.version++
  }

  /** Number of painted cells. */
  get size(): number {
    return this.cells.size
  }

  /** Cell counts per resolution present, coarsest first. */
  resolutionCounts(): [resolution: number, count: number][] {
    const counts = new Map<number, number>()
    for (const cell of this.cells.keys()) {
      const resolution = getResolution(cell)
      counts.set(resolution, (counts.get(resolution) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => a[0] - b[0])
  }

  maxIntensity(): number {
    let highest = 0
    for (const intensity of this.cells.values()) if (intensity > highest) highest = intensity
    return highest
  }

  /** Total mass: sum of intensity x area, km². */
  mass(): number {
    let total = 0
    for (const [cell, intensity] of this.cells) total += intensity * this.area(cell)
    return total
  }

  area(cell: H3Cell): SquareKm {
    let area = this.areaCache.get(cell)
    if (area === undefined) {
      area = cellArea(cell)
      this.areaCache.set(cell, area)
    }
    return area
  }

  centre(cell: H3Cell): LatLon {
    let centre = this.centreCache.get(cell)
    if (centre === undefined) {
      const [lat, lon] = cellToLatLng(cell)
      centre = { lat, lon }
      this.centreCache.set(cell, centre)
    }
    return centre
  }

  /** Sparse wire form: H3 index -> intensity. */
  toRecord(): Record<H3Cell, number> {
    const out: Record<H3Cell, number> = {}
    for (const [cell, intensity] of this.cells) out[cell] = intensity
    return out
  }

  /** Rebuild a layer from its wire form. */
  static fromRecord(cells: Record<H3Cell, number>): PaintLayer {
    const layer = new PaintLayer()
    for (const [cell, intensity] of cellEntries(cells)) if (intensity > 0) layer.cells.set(cell, intensity)
    layer.version++
    return layer
  }

  *toCells(): IterableIterator<PaintCell> {
    for (const [cell, intensity] of this.cells) {
      const { lat, lon } = this.centre(cell)
      yield { lat, lon, intensity, area: this.area(cell), h3: cell }
    }
  }

  /**
   * GeoJSON polygons with `v` in [0,1] = intensity relative to the max.
   * Coarse cells come first so finer detail draws on top.
   */
  toGeoJSON(): GeoJSON.FeatureCollection<GeoJSON.Polygon, { v: number }> {
    const max = this.maxIntensity() || 1
    const byResolution: GeoJSON.Feature<GeoJSON.Polygon, { v: number }>[][] = []
    for (const [cell, intensity] of this.cells) {
      const resolution: number = getResolution(cell)
      ;(byResolution[resolution] ??= []).push({
        type: "Feature",
        properties: { v: intensity / max },
        geometry: { type: "Polygon", coordinates: [this.boundary(cell)] }
      })
    }
    return { type: "FeatureCollection", features: byResolution.flat() }
  }

  private boundary(cell: H3Cell): Ring {
    let boundary = this.boundaryCache.get(cell)
    if (boundary === undefined) {
      boundary = unwrapAntimeridian([cellBoundaryLonLat(cell)])[0]!
      this.boundaryCache.set(cell, boundary)
    }
    return boundary
  }
}
