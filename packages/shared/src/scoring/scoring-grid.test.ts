import { describe, expect, it } from "vite-plus/test"
import { h3Resolution } from "../h3.ts"
import { AnswerType, type Outline } from "../questions.ts"
import { outlineCells, resolutionForTolerance, scoringResolution } from "./scoring-grid.ts"

/** A square `degrees` across, on the equator. */
const square = (degrees: number): Outline => [
  [
    [
      [0, 0],
      [degrees, 0],
      [degrees, degrees],
      [0, degrees],
      [0, 0]
    ]
  ]
]

describe("scoringResolution", () => {
  it("keeps the tolerance's resolution for a place with cells enough", () => {
    const answer = { type: AnswerType.AREA, tolerance: 100, polygons: square(20) } as const
    expect(scoringResolution(answer)).toBe(resolutionForTolerance(100))
  })

  it("goes finer for a place small for its tolerance, only until it has 200 cells", () => {
    const polygons = square(0.5)
    const resolution = scoringResolution({ type: AnswerType.AREA, tolerance: 100, polygons })
    expect(outlineCells(polygons, resolution).length).toBeGreaterThanOrEqual(200)
    expect(outlineCells(polygons, h3Resolution(resolution - 1)).length).toBeLessThan(200)
  })

  it("scores a point on cells no coarser than resolution 5", () => {
    expect(scoringResolution({ type: AnswerType.POINT, tolerance: 500 })).toBe(5)
  })
})
