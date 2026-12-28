import { describe, expect, it } from "vite-plus/test"
import { cellToLatLng, h3Resolution, latLngToCell } from "../h3.ts"
import { greatCircleDistance } from "../geo.ts"
import { PaintLayer, cellSpacing } from "./paint.ts"

describe("PaintLayer", () => {
  it("stamps a soft disc and erases it again", () => {
    const layer = new PaintLayer()
    const stamped = layer.stamp({ lat: 27, lon: 78 }, 60, 1)
    expect(cellSpacing(stamped.resolution)).toBeLessThanOrEqual(60 / 5)
    expect(layer.cells.size).toBeGreaterThan(10)
    expect(layer.maxIntensity()).toBeCloseTo(1, 6)
    layer.stamp({ lat: 27, lon: 78 }, 60, -1)
    expect(layer.isEmpty).toBe(true)
  })

  it("picks a coarser resolution for a big brush, so the cell count stays bounded at any zoom", () => {
    for (const radius of [0.5, 5, 50, 500, 3000]) {
      const layer = new PaintLayer()
      layer.stamp({ lat: 51.5, lon: -0.1 }, radius, 1)
      // Between 5 and 13 rings depending on where the radius falls between H3 steps.
      expect(layer.size).toBeLessThan(600)
      expect(layer.size).toBeGreaterThan(0)
    }
    const layer = new PaintLayer()
    expect(layer.stampResolution(3000)).toBeLessThanOrEqual(2)
    expect(layer.stampResolution(0.5)).toBeGreaterThanOrEqual(9)
  })

  it("lays cells no closer than the smallest spacing asked, so a small brush is a ring or two", () => {
    const layer = new PaintLayer()
    for (const radius of [1, 10, 100, 1000]) {
      // A brush 6 px wide in radius, with cells at least 3 px apart.
      const minSpacing = radius / 2
      const { resolution, rings } = layer.stampPlan(radius, minSpacing)
      expect(cellSpacing(resolution)).toBeGreaterThanOrEqual(minSpacing)
      expect(rings).toBeLessThanOrEqual(2)
    }
    // A brush the floor does not reach is laid as without one.
    expect(layer.stampPlan(100, 1)).toEqual(layer.stampPlan(100))
  })

  it("a brush smaller than half a cell paints exactly one cell", () => {
    const layer = new PaintLayer()
    const spacing = cellSpacing(h3Resolution(5))
    const tiny = 0.3 * spacing
    expect(layer.stampPlan(tiny, spacing)).toEqual({ resolution: 5, rings: 0 })
    expect(layer.stampCells({ lat: 51.5, lon: -0.1 }, tiny, spacing)).toEqual([
      latLngToCell(51.5, -0.1, h3Resolution(5))
    ])
    const r = layer.stamp({ lat: 51.5, lon: -0.1 }, tiny, 1, spacing)
    expect(r.cells).toBe(1)
    expect(layer.size).toBe(1)
    expect(layer.maxIntensity()).toBeCloseTo(1, 6)
    // And erasing with the same tiny brush takes it away again.
    layer.stamp({ lat: 51.5, lon: -0.1 }, tiny, -1, spacing)
    expect(layer.isEmpty).toBe(true)
    // Just over half a cell is the familiar seven-cell stamp.
    expect(layer.stampPlan(0.6 * spacing, spacing).rings).toBe(1)
  })

  it("erasing with a small brush inside a coarse cell removes only the part under the brush", () => {
    const layer = new PaintLayer()
    const brush = { lat: 51.5, lon: -0.1 }
    layer.stamp(brush, 400, 1) // coarse cells, ~resolution 3
    const before = layer.mass()
    const coarseResolution = Math.min(...layer.resolutionCounts().map(([r]) => r))
    expect(coarseResolution).toBeLessThan(6)
    const far = [...layer.cells].filter(([cell]) => {
      const [lat, lon] = cellToLatLng(cell)
      return greatCircleDistance(brush, { lat, lon }) > 100
    })
    expect(far.length).toBeGreaterThan(0)
    layer.erase(brush, 5, 10) // hard erase, 5 km brush
    const after = layer.mass()
    expect(after).toBeLessThan(before)
    // Removed mass is on the order of the erase footprint, not the coarse cell.
    expect(before - after).toBeLessThan(0.02 * before)
    // Splitting refined only near the brush: the layer is still small.
    expect(layer.size).toBeLessThan(600)
    // Far from the brush the paint is untouched.
    for (const [cell, value] of far) expect(layer.cells.get(cell), cell).toBe(value)
  })

  it("erasing everything under a brush of the same size clears it", () => {
    const layer = new PaintLayer()
    layer.stamp({ lat: 27, lon: 78 }, 100, 1)
    layer.erase({ lat: 27, lon: 78 }, 100, 1)
    expect(layer.isEmpty).toBe(true)
  })

  it("splitting a cell conserves mass exactly", () => {
    const layer = new PaintLayer()
    layer.stamp({ lat: 40, lon: -3 }, 300, 1)
    const before = layer.mass()
    // A zero-strength erase still refines the straddling cells.
    layer.erase({ lat: 40, lon: -3 }, 5, 0)
    // H3 children areas sum to the parent's to within geodesic rounding.
    expect(Math.abs(layer.mass() - before) / before).toBeLessThan(1e-6)
  })
})

describe("mixed resolutions", () => {
  it("draws coarse cells before fine ones", () => {
    const layer = new PaintLayer()
    layer.stamp({ lat: 27, lon: 78 }, 3, 1)
    layer.stamp({ lat: 27, lon: 78 }, 800, 1)
    const fc = layer.toGeoJSON()
    const sizes = fc.features.map((feature) => {
      const ring = feature.geometry.coordinates[0]!
      return Math.abs(ring[0]![0]! - ring[3]![0]!)
    })
    // Sizes never increase after the first decrease.
    let decreased = false
    for (let i = 1; i < sizes.length; i++) {
      if (sizes[i]! < sizes[i - 1]! * 0.5) decreased = true
      if (decreased) expect(sizes[i]!).toBeLessThan(sizes[0]! * 0.5)
    }
    expect(decreased).toBe(true)
  })
})
