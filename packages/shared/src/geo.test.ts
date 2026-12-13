import { describe, expect, it } from "vite-plus/test"
import { outlineLines, wrapLongitude, type Ring } from "./geo.ts"

describe("wrapLongitude", () => {
  it("brings a longitude into [-180, 180)", () => {
    expect(wrapLongitude(190)).toBe(-170)
    expect(wrapLongitude(-190)).toBe(170)
    expect(wrapLongitude(180)).toBe(-180)
    expect(wrapLongitude(45)).toBe(45)
  })
})

describe("outlineLines", () => {
  it("draws a ring whole", () => {
    const ring: Ring = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0]
    ]
    expect(outlineLines([[ring]])).toEqual([ring])
  })

  it("leaves out the edge along 180°, where the land was split", () => {
    const westOfTheLine: Ring = [
      [170, 60],
      [180, 60],
      [180, 70],
      [170, 60]
    ]
    expect(outlineLines([[westOfTheLine]])).toEqual([
      [
        [170, 60],
        [180, 60]
      ],
      [
        [180, 70],
        [170, 60]
      ]
    ])
  })

  it("keeps an edge that only touches 180° at one end", () => {
    const ring: Ring = [
      [-180, 60],
      [-170, 60],
      [-170, 70],
      [-180, 60]
    ]
    expect(outlineLines([[ring]])).toEqual([ring])
  })
})
