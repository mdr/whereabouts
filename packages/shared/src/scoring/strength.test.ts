import { describe, expect, it } from "vite-plus/test"
import { cellArea, cellToChildren, cellToLatLng, gridDisk, h3Resolution, latLngToCell, type H3Cell } from "../h3.ts"
import { AnswerType, type PointAnswer } from "../questions.ts"
import type { Points } from "../units.ts"
import { scoreAnswer } from "./regions.ts"
import { buildDistribution, type Distribution } from "./scoring.ts"
import { weighedByStrength } from "./strength.ts"

const paint = (strengths: [H3Cell, number][], floor = 0): Distribution =>
  buildDistribution(
    strengths.map(([cell, intensity]) => {
      const [lat, lon] = cellToLatLng(cell)
      return { lat, lon, intensity, area: cellArea(cell), h3: cell }
    }),
    floor
  )
const at = (lat: number, lon: number, resolution = 4): H3Cell => latLngToCell(lat, lon, h3Resolution(resolution))
const shareOf = ({ points }: Distribution, cell: H3Cell): number => points.find((point) => point.cell === cell)?.p ?? 0

describe("weighing paint by strength", () => {
  it("counts paint three times as strong nine times as much, for its area", () => {
    const [strong, weak] = [at(46, 14), at(10, 14)]
    const weighed = weighedByStrength(
      paint([
        [strong, 3],
        [weak, 1]
      ])
    )
    const perArea = (cell: H3Cell): number => shareOf(weighed, cell) / cellArea(cell)
    expect(perArea(strong) / perArea(weak)).toBeCloseTo(9, 6)
  })

  it("leaves an even coat as it is, and the world floor's share alone", () => {
    const cells = gridDisk(at(46, 14), 2)
    const even = paint(
      cells.map((cell) => [cell, 1]),
      0.05
    )
    const weighed = weighedByStrength(even)
    for (const cell of cells) expect(shareOf(weighed, cell)).toBeCloseTo(shareOf(even, cell), 9)
    expect(weighed.floor).toBe(0.05)
  })

  it("adds up paint of different cell sizes where it overlaps", () => {
    const coarse = at(46, 14, 3)
    const [fine, ...rest] = cellToChildren(coarse, h3Resolution(4))
    const layered = weighedByStrength(
      paint([
        [coarse, 1],
        [fine!, 2]
      ])
    )
    const flat = weighedByStrength(paint([[fine!, 3], ...rest.map((cell): [H3Cell, number] => [cell, 1])]))
    expect(shareOf(layered, coarse)).toBe(0)
    for (const cell of [fine!, ...rest]) expect(shareOf(layered, cell)).toBeCloseTo(shareOf(flat, cell), 9)
  })
})

describe("scoring a point by strength", () => {
  const answer: PointAnswer = { type: AnswerType.POINT, at: { lat: 46.36, lon: 14.09 } }
  const wide = gridDisk(at(46.36, 14.09, 3), 9)
  const centre = gridDisk(at(46.36, 14.09, 5), 3)
  const score = (strength: number): Points =>
    scoreAnswer(
      paint([
        ...wide.map((cell): [H3Cell, number] => [cell, 1]),
        ...centre.map((cell): [H3Cell, number] => [cell, strength])
      ]),
      answer
    ).score

  it("scores a strong centre in thin, wide paint well above the thin paint alone", () => {
    expect(score(30)).toBeGreaterThan(score(0) + 150)
    expect(score(30)).toBeGreaterThan(score(5))
  })
})
