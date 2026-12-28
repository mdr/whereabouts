import { answerScale } from "./questions.ts"
import { describe, expect, it } from "vite-plus/test"
import {
  HINT_WIDTH_TOLERANCES,
  MAX_HINT_WIDTH,
  describeHint,
  hintBand,
  inHintBand,
  seededUnit,
  stretchOf,
  trimToHint,
  HintAxis
} from "./hints.ts"
import outlinesJson from "../outlines.json" with { type: "json" }
import { CATALOGUE, outlinesFrom } from "./catalogue/catalogue.ts"
import { roundHintBand } from "./game/question-views.ts"
import { AnswerType, answerCentre, type Outline } from "./questions.ts"

const OUTLINES = outlinesFrom(outlinesJson)
import { PaintLayer } from "./paint/paint.ts"
import { cellToLatLng, h3Resolution, latLngToCell, type H3Cell, getRes0Cells, getResolution } from "./h3.ts"
import type { Degrees } from "./units.ts"

describe("hintBand", () => {
  const axes: HintAxis[] = [HintAxis.LATITUDE, HintAxis.LONGITUDE]

  it("always holds the answer, for every question and either axis, wherever in the band it falls", () => {
    for (const { answer } of CATALOGUE) {
      const at = answerCentre(answer)
      for (const axis of axes)
        for (const along of [0, 0.37, 1])
          expect(inHintBand(hintBand(at, answerScale(answer), axis, along), at)).toBe(true)
    }
  })

  it("holds the whole of an area, for every area question and either axis, wherever in the band it falls", () => {
    const misses: string[] = []
    for (const question of CATALOGUE) {
      const { answer } = question
      if (answer.type !== AnswerType.AREA) continue
      const outline = OUTLINES.get(answer.outline)!
      const points = outline.flatMap((polygon) => polygon[0]!).map(([lon, lat]) => ({ lat, lon }))
      for (const axis of axes)
        for (const seed of [1, 2, 3]) {
          const band = roundHintBand(question, OUTLINES, seed, 0, axis)
          if (!points.every((point) => inHintBand(band, point))) misses.push(`${question.id} ${axis}`)
        }
    }
    expect(misses).toEqual([])
  })

  it("holds all of Lake Ladoga, which is wider than ten of its tolerances", () => {
    const ladoga = CATALOGUE.find((question) => question.id === "lake-lake-ladoga")!
    for (const seed of [1, 2, 3, 4, 5]) {
      const band = roundHintBand(ladoga, OUTLINES, seed, 0, HintAxis.LONGITUDE)
      expect(band.from).toBeLessThanOrEqual(29.8)
      expect(band.to).toBeGreaterThanOrEqual(33)
    }
  })

  it("takes the short way round an area across 180°", () => {
    const fiji: Outline = [
      [
        [
          [177, -17],
          [180, -16],
          [-179, -17],
          [177, -17]
        ]
      ]
    ]
    expect(stretchOf(fiji, HintAxis.LONGITUDE)).toEqual({ from: 177, to: -179 })
  })

  it("is about ten tolerances wide, and never puts the answer at an edge", () => {
    const answer = { lat: 27.1751, lon: 78.0421 }
    for (const along of [0, 1]) {
      const band = hintBand(answer, 150, HintAxis.LATITUDE, along)
      const km = (band.to - band.from) * 111.195
      expect(km).toBeGreaterThanOrEqual(HINT_WIDTH_TOLERANCES * 150)
      expect(km).toBeLessThan(HINT_WIDTH_TOLERANCES * 150 + 2 * 111.195)
      expect(answer.lat - band.from).toBeGreaterThan(0.1 * (band.to - band.from))
      expect(band.to - answer.lat).toBeGreaterThan(0.1 * (band.to - band.from))
    }
  })

  it("is at most 3,000 km wide, however generous the tolerance", () => {
    const yaren = { lat: -0.547, lon: 166.92 }
    const latitude = hintBand(yaren, 800, HintAxis.LATITUDE, 0.5)
    expect((latitude.to - latitude.from) * 111.195).toBeLessThan(MAX_HINT_WIDTH + 2 * 111.195)
    const longitude = hintBand(yaren, 800, HintAxis.LONGITUDE, 0.5)
    expect((longitude.to - longitude.from) * 111.195).toBeLessThan(MAX_HINT_WIDTH + 2 * 111.195)
  })

  it("wraps a longitude band across 180°, and stays inside the poles", () => {
    const fiji = { lat: -17.7, lon: 179.5 }
    const band = hintBand(fiji, 150, HintAxis.LONGITUDE, 0.5)
    expect(band.from).toBeGreaterThan(band.to)
    expect(inHintBand(band, fiji)).toBe(true)
    expect(inHintBand(band, { lat: 0, lon: 0 })).toBe(false)
    const pole = hintBand({ lat: 89, lon: 0 }, 300, HintAxis.LATITUDE, 1)
    expect(pole.to).toBeLessThanOrEqual(90)
    expect(inHintBand(pole, { lat: 89, lon: 0 })).toBe(true)
  })

  it("rounds a narrow band to tenths of a degree", () => {
    const band = hintBand({ lat: 51.5, lon: -0.1 }, 10, HintAxis.LATITUDE, 0.5)
    expect(band.to - band.from).toBeLessThan(2)
    expect(band.from * 10).toBe(Math.round(band.from * 10))
  })
})

describe("trimToHint", () => {
  const latLon = (cell: H3Cell): { lat: Degrees; lon: Degrees } => {
    const [lat, lon] = cellToLatLng(cell)
    return { lat, lon }
  }

  it("keeps the paint in the band, cut down two levels at its edges", () => {
    const layer = new PaintLayer()
    layer.stamp({ lat: 30, lon: 10 }, 1500, 1)
    const band = { axis: HintAxis.LATITUDE, from: 28, to: 34 }
    const kept = trimToHint(layer.cells, band)
    expect(kept.size).toBeGreaterThan(0)
    expect(kept.size).toBeLessThan(layer.cells.size * 4)
    const lats = [...kept.keys()].map((cell) => latLon(cell).lat)
    expect(Math.min(...lats)).toBeGreaterThan(27)
    expect(Math.max(...lats)).toBeLessThan(35)
    // The paint in the band is all still there.
    expect(
      [...layer.cells.keys()]
        .filter((cell) => latLon(cell).lat > 29 && latLon(cell).lat < 33)
        .every((cell) => kept.has(cell))
    ).toBe(true)
  })

  it("splits a coarse cell two levels at most, however narrow the band", () => {
    const world = new Map(getRes0Cells().map((cell) => [cell, 1]))
    const kept = trimToHint(world, { axis: HintAxis.LATITUDE, from: 51.4, to: 51.6 })
    expect(kept.size).toBeLessThan(world.size * 49)
    for (const cell of kept.keys()) expect(getResolution(cell)).toBeLessThanOrEqual(2)
  })

  it("keeps a longitude band across 180° as one band", () => {
    const resolution = h3Resolution(3)
    const cells = new Map([
      [latLngToCell(0, 179, resolution), 1],
      [latLngToCell(0, -179, resolution), 1],
      [latLngToCell(0, 0, resolution), 1]
    ])
    const kept = trimToHint(cells, { axis: HintAxis.LONGITUDE, from: 175, to: -175 })
    expect([...kept.keys()].map((cell) => Math.round(latLon(cell).lon)).sort()).toEqual([-179, 179])
  })
})

describe("describeHint", () => {
  it("names the edges with compass letters", () => {
    expect(describeHint({ axis: HintAxis.LATITUDE, from: 23, to: 37 })).toBe("Between 23°N and 37°N")
    expect(describeHint({ axis: HintAxis.LATITUDE, from: -5.5, to: 4 })).toBe("Between 5.5°S and 4°N")
    expect(describeHint({ axis: HintAxis.LONGITUDE, from: 170, to: -165 })).toBe("Between 170°E and 165°W")
  })
})

describe("seededUnit", () => {
  it("depends only on its inputs, and spreads across 0 to 1", () => {
    expect(seededUnit(1, 2, 3)).toBe(seededUnit(1, 2, 3))
    const values = Array.from({ length: 200 }, (_, i) => seededUnit(42, i, 1))
    expect(Math.min(...values)).toBeLessThan(0.1)
    expect(Math.max(...values)).toBeGreaterThan(0.9)
    for (const value of values) expect(value >= 0 && value < 1).toBe(true)
  })
})
