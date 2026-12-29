import { describe, expect, it } from "vite-plus/test"
import { buildDistribution } from "./scoring.ts"

describe("buildDistribution", () => {
  const cell = (intensity: number, area = 1): { intensity: number; area: number; lat: number; lon: number } => ({
    lat: 27.175,
    lon: 78.042,
    intensity,
    area
  })

  it("has no points when nothing is painted, skipping cells with no or negative paint", () => {
    expect(buildDistribution([])).toEqual({ points: [] })
    expect(buildDistribution([cell(0), cell(-1)])).toEqual({ points: [] })
    expect(buildDistribution([cell(0), cell(-1), cell(2)]).points.map(({ p }) => p)).toEqual([1])
  })

  it("shares the paint by intensity times area", () => {
    expect(buildDistribution([cell(1, 3), cell(2, 1)]).points.map(({ p }) => p)).toEqual([0.6, 0.4])
  })
})
