import { describe, expect, it } from "vite-plus/test"
import { cellToChildren, h3Resolution, latLngToCell, type H3Cell } from "../h3.ts"
import { outlineId, type OutlineId } from "../ids.ts"
import type { Outline } from "../questions.ts"
import type { Degrees } from "../units.ts"
import { missAt } from "./average-miss.ts"
import { offPlaceMiss } from "./border.ts"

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

describe("offPlaceMiss", () => {
  const small = box("small", 0, 1, 1)
  const wide = box("wide", 0, 40, 20)

  it("counts the same distance alike for a small place and a huge one", () => {
    const south = -500 / KM_PER_DEGREE
    const missSmall = offPlaceMiss([[at(south, 0.5), 1]], small)
    const missWide = offPlaceMiss([[at(south, 20), 1]], wide)
    expect(missSmall).toBeCloseTo(missAt(500), 1)
    expect(missWide).toBeCloseTo(missSmall, 1)
  })

  it("measures to the middle of a long straight edge, not its corners", () => {
    expect(offPlaceMiss([[at(-0.5, 20), 1]], wide)).toBeLessThan(0.15)
  })

  it("weighs each cell by its mass", () => {
    const near = at(-2, 0.5)
    const far = at(-60, 0.5)
    const [nearMiss, farMiss] = [near, far].map((cell) => offPlaceMiss([[cell, 1]], small))
    expect(
      offPlaceMiss(
        [
          [near, 0.25],
          [far, 0.75]
        ],
        small
      )
    ).toBeCloseTo(0.25 * nearMiss! + 0.75 * farMiss!, 9)
  })

  it("counts a coarse cell as the finer cells it is made of", () => {
    const coarse = at(-6, 5, 1)
    const children = cellToChildren(coarse, h3Resolution(4))
    const split = offPlaceMiss(
      children.map((child) => [child, 1 / children.length]),
      small
    )
    expect(offPlaceMiss([[coarse, 1]], small)).toBeCloseTo(split, 1)
  })
})
