import { describe, expect, it } from "vite-plus/test"
import { cellArea, cellToLatLng, getRes0Cells, gridDisk, h3Resolution, latLngToCell, type H3Cell } from "../h3.ts"
import type { LatLon } from "../geo.ts"
import type { Km, Points } from "../units.ts"
import { missAt, nearnessOf, scorePoint } from "./average-miss.ts"
import { PASS_SCORE, buildDistribution, type Distribution } from "./scoring.ts"

const paris: LatLon = { lat: 48.86, lon: 2.35 }
const north = (km: Km): LatLon => ({ lat: paris.lat + km / 111.2, lon: paris.lon })

const shares = (parts: [H3Cell[], number][], floor = 0): Distribution =>
  buildDistribution(
    parts.flatMap(([cells, share]) => {
      const total = cells.reduce((sum, cell) => sum + cellArea(cell), 0)
      return cells.map((cell) => {
        const [lat, lon] = cellToLatLng(cell)
        return { lat, lon, intensity: share / total, area: cellArea(cell), h3: cell }
      })
    }),
    floor
  )
const dot = ({ lat, lon }: LatLon): H3Cell[] => [latLngToCell(lat, lon, h3Resolution(6))]
const dotScore = (km: Km): Points => scorePoint(shares([[dot(north(km)), 1]]), paris)

/** What painting `share` on one of two far-apart places expects, when it is the place with chance `belief`. */
const expected = (belief: number, share: number): Points => {
  const there: LatLon = { lat: -33.9, lon: 151.2 }
  const parts: [H3Cell[], number][] = [
    [dot(paris), share],
    [dot(there), 1 - share]
  ]
  const painted = shares(parts.filter(([, amount]) => amount > 0))
  return belief * scorePoint(painted, paris) + (1 - belief) * scorePoint(painted, there)
}

describe("the average miss", () => {
  it("is half at 500 km, nothing on the answer and nearly all of it far away", () => {
    expect(missAt(0)).toBe(0)
    expect(missAt(500)).toBe(0.5)
    expect(missAt(15_000)).toBeGreaterThan(0.95)
  })

  it("gives nearness from 1 to 0", () => {
    expect([nearnessOf(0), nearnessOf(1)]).toEqual([1, 0])
    expect(nearnessOf(0.25)).toBeCloseTo(0.875, 9)
  })
})

describe("scoring a point", () => {
  it.each([
    [0, 1000],
    [300, 770],
    [1000, 456],
    [8000, 87]
  ])("a dot %i km off scores about %i", (km, score) => {
    expect(Math.abs(dotScore(km) - score)).toBeLessThan(10)
  })

  it("does not depend on how fine the brush was", () => {
    const blob = (resolution: number, rings: number): Points =>
      scorePoint(shares([[gridDisk(latLngToCell(paris.lat, paris.lon, h3Resolution(resolution)), rings), 1]]), paris)
    // A cell, and the same area to within a few percent in cells a step finer.
    expect(Math.abs(blob(3, 0) - blob(4, 1))).toBeLessThan(15)
  })

  it("leaves the world floor out", () => {
    expect(scorePoint(shares([[dot(paris), 1]], 0.05), paris)).toBeGreaterThan(995)
  })

  it("scores paint over the whole world below a pass", () => {
    expect(scorePoint(shares([[getRes0Cells(), 1]]), paris)).toBeLessThan(150)
    expect(PASS_SCORE.score).toBeGreaterThan(150)
  })
})

describe("hedging between two far-apart places", () => {
  it("beats betting on one when they are equally likely", () => {
    expect(expected(0.5, 0.5)).toBeGreaterThan(expected(0.5, 1) + 50)
  })

  it("about breaks even when one is much likelier", () => {
    expect(Math.abs(expected(0.8, 0.8) - expected(0.8, 1))).toBeLessThan(20)
  })
})
