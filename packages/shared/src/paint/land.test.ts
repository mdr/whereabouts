import { scoringResolution } from "../scoring/scoring-grid.ts"
import { describe, expect, it } from "vite-plus/test"
import {
  cellToChildren,
  cellToParent,
  getResolution,
  h3Resolution,
  latLngToCell,
  type H3Cell,
  getRes0Cells
} from "../h3.ts"
import landJson from "../../land.json" with { type: "json" }
import outlinesJson from "../../outlines.json" with { type: "json" }
import { LandMask, trimSea } from "./land.ts"
import { CATALOGUE, outlinesFrom } from "../catalogue/catalogue.ts"
import { AnswerType, QuestionType } from "../questions.ts"
import { regionCells, regionScoringResolution, scoredAnswer } from "../scoring/regions.ts"

const mask = new LandMask(landJson)
const at = (lat: number, lon: number, resolution: number): H3Cell => latLngToCell(lat, lon, h3Resolution(resolution))

describe("land mask", () => {
  it("keeps paint on every point answer at its scoring grid, save those further out than the mask reaches", () => {
    const answers = CATALOGUE.flatMap((question) =>
      question.answer.type === AnswerType.POINT ? [{ name: question.label, ...question.answer.at }] : []
    )
    const trimmed = answers.filter(
      (answer) => !mask.nearLand(at(answer.lat, answer.lon, scoringResolution({ type: AnswerType.POINT })))
    )
    // A reef and two islets too small for Natural Earth's land.
    expect(trimmed.map((answer) => answer.name)).toEqual([
      "Maya Bay, Thailand",
      "Great Barrier Reef, Queensland",
      "Skellig Michael, County Kerry"
    ])
  })

  it("keeps a whole country painted exactly", () => {
    // Every cell whose centre is in the outline, at the scoring resolution (the
    // region's own answer point is only for framing: Indonesia's is at sea).
    const outlines = outlinesFrom(outlinesJson)
    for (const question of CATALOGUE.filter(
      (question) => question.type === QuestionType.COUNTRY && question.answer.type === AnswerType.AREA
    )) {
      const a = scoredAnswer(question.answer, outlines)
      if (a.type !== AnswerType.AREA) throw new Error(`${question.id} is not painted whole`)
      const lost = regionCells(a, regionScoringResolution(a.tolerance)).filter((cell) => !mask.nearLand(cell))
      expect(lost, `${question.label}: run scripts/land-answers.ts`).toEqual([])
    }
  })

  it("trims open ocean, keeps coasts and small islands", () => {
    for (const [lat, lon] of [
      [0, -140], // mid-Pacific
      [30, -40], // mid-Atlantic
      [-40, 80] // south Indian Ocean
    ])
      expect(mask.nearLand(at(lat!, lon!, 6)), `${lat}, ${lon}`).toBe(false)
    for (const [lat, lon] of [
      [51.5, -0.1], // London
      [50.06, -5.7], // Land's End, on the coast
      [49.95, -6.35], // the Isles of Scilly
      [-8.52, 179.2], // Funafuti, Tuvalu
      [-0.53, 166.93] // Nauru
    ])
      expect(mask.nearLand(at(lat!, lon!, 8)), `${lat}, ${lon}`).toBe(true)
  })

  it("judges a coarse cell by whether any of it is near land", () => {
    // A resolution-1 cell over the English Channel has land in it; one in the mid-Pacific has none.
    expect(mask.nearLand(at(50, -2, 1))).toBe(true)
    expect(mask.nearLand(at(0, -140, 1))).toBe(false)
    // A fine cell inside a compacted land cell (central Africa) is near land.
    const inland = at(5, 22, 9)
    expect(mask.nearLand(inland)).toBe(true)
    expect(mask.nearLand(cellToChildren(cellToParent(inland, h3Resolution(3)), h3Resolution(4))[0]!)).toBe(true)
  })

  it("trimSea keeps the land cells with their intensity and drops the rest", () => {
    const london = at(51.5, -0.1, 6)
    const ocean = at(0, -140, 6)
    const kept = trimSea(
      new Map([
        [london, 2],
        [ocean, 1]
      ]),
      mask
    )
    expect([...kept]).toEqual([[london, 2]])
  })

  it("splits a coarse cell that is partly at sea into its cells near land, two levels down, at the same density", () => {
    // A resolution-3 cell on the Italian coast near Naples: part land, part Tyrrhenian Sea.
    const coast = at(40.7, 14.0, 3)
    const kept = trimSea(new Map([[coast, 3]]), mask)
    expect(kept.has(coast)).toBe(false)
    expect(kept.size).toBeGreaterThan(0)
    expect(kept.size).toBeLessThan(cellToChildren(coast, h3Resolution(5)).length)
    for (const [cell, count] of kept) {
      expect(getResolution(cell)).toBe(5)
      expect(count).toBe(3)
      expect(mask.nearLand(cell)).toBe(true)
    }
    // A split child that is also painted on its own gets both densities.
    const child = [...kept.keys()].find((cell) => trimSea(new Map([[cell, 1]]), mask).has(cell))!
    expect(
      trimSea(
        new Map([
          [coast, 3],
          [child, 1]
        ]),
        mask
      ).get(child)
    ).toBe(4)
    // A coarse cell wholly on land stays as it is.
    const inland = at(5, 22, 3)
    expect([...trimSea(new Map([[inland, 1]]), mask)]).toEqual([[inland, 1]])
  })

  it("splits no finer than the mask, and judges finer paint as it is", () => {
    const coast = at(40.7, 14.0, 5)
    for (const cell of trimSea(new Map([[coast, 3]]), mask).keys()) expect(getResolution(cell)).toBeLessThanOrEqual(6)
    const london = at(51.5, -0.1, 11)
    const ocean = at(0, -140, 11)
    expect([
      ...trimSea(
        new Map([
          [london, 1],
          [ocean, 1]
        ]),
        mask
      ).keys()
    ]).toEqual([london])
  })

  it("splits a world of coarse cells into at most 49 pieces each", () => {
    const world = new Map(getRes0Cells().map((cell) => [cell, 1]))
    expect(trimSea(world, mask).size).toBeLessThan(world.size * 49)
  })
})
