import { describe, expect, it } from "vite-plus/test"
import { cellToChildren, h3Resolution, latLngToCell, type H3Cell } from "../h3.ts"
import { outlineId, type OutlineId } from "../ids.ts"
import type { Outline } from "../questions.ts"
import type { Degrees } from "../units.ts"
import { borderCredit, offPlaceCredit } from "./border.ts"

/** A box on the equator, its long edges straight between far corners. */
const box = (
  name: string,
  west: Degrees,
  east: Degrees,
  north: Degrees
): { outline: OutlineId; polygons: Outline } => ({
  outline: outlineId(name),
  polygons: [
    [
      [
        [west, 0],
        [east, 0],
        [east, north],
        [west, north],
        [west, 0]
      ]
    ]
  ]
})

const KM_PER_DEGREE = 111.2
const at = (lat: Degrees, lon: Degrees, resolution = 4): H3Cell => latLngToCell(lat, lon, h3Resolution(resolution))

describe("borderCredit", () => {
  it("is full at the border and falls with distance", () => {
    expect(borderCredit(0)).toBe(1)
    expect(borderCredit(150)).toBeCloseTo((0.5 + 2 ** -(1 / 16) + 2 ** -(1 / 256)) / 3, 9)
    expect(borderCredit(5000)).toBeLessThan(0.02)
  })
})

describe("offPlaceCredit", () => {
  const small = box("small", 0, 1, 1)
  const wide = box("wide", 0, 40, 20)

  it("credits the same miss alike for a small place and a huge one", () => {
    const south = -500 / KM_PER_DEGREE
    const missSmall = offPlaceCredit([[at(south, 0.5), 1]], small)
    const missWide = offPlaceCredit([[at(south, 20), 1]], wide)
    expect(missSmall).toBeCloseTo(borderCredit(500), 1)
    expect(missWide).toBeCloseTo(missSmall, 1)
  })

  it("measures to the middle of a long straight edge, not its corners", () => {
    expect(offPlaceCredit([[at(-0.5, 20), 1]], wide)).toBeGreaterThan(0.9)
  })

  it("weighs each cell by its mass", () => {
    const near = at(-2, 0.5)
    const far = at(-60, 0.5)
    const [nearCredit, farCredit] = [near, far].map((cell) => offPlaceCredit([[cell, 1]], small))
    expect(
      offPlaceCredit(
        [
          [near, 0.25],
          [far, 0.75]
        ],
        small
      )
    ).toBeCloseTo(0.25 * nearCredit! + 0.75 * farCredit!, 9)
  })

  it("credits a coarse cell as the finer cells it is made of", () => {
    const coarse = at(-6, 5, 1)
    const children = cellToChildren(coarse, h3Resolution(4))
    const split = offPlaceCredit(
      children.map((child) => [child, 1 / children.length]),
      small
    )
    expect(offPlaceCredit([[coarse, 1]], small)).toBeCloseTo(split, 1)
  })
})
