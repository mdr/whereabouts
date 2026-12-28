import { describe, expect, it } from "vite-plus/test"
import { insidePolygon } from "../geo.ts"
import { cellArea, cellToLatLng, gridDisk, latLngToCell } from "../h3.ts"
import outlinesJson from "../../outlines.json" with { type: "json" }
import { CATALOGUE, isFlagQuestion, outlinesFrom } from "./catalogue.ts"
import { resolutionForTolerance } from "../scoring/scoring-grid.ts"
import { buildDistribution, scoreDistribution, type Distribution } from "../scoring/scoring.ts"
import {
  AnswerType,
  FLAG_AREA_PROMPT,
  FLAG_POINT_PROMPT,
  QuestionType,
  promptOf,
  type Answer,
  type FlagQuestion
} from "../questions.ts"

const FLAGS = CATALOGUE.filter(isFlagQuestion)
const OUTLINES = outlinesFrom(outlinesJson)
const flag = (code: string): FlagQuestion => FLAGS.find((question) => question.clue.flag === code)!

describe("flag questions", () => {
  it("are one per country, well formed", () => {
    expect(FLAGS.length).toBeGreaterThan(190)
    expect(new Set(FLAGS.map((question) => question.clue.flag)).size).toBe(FLAGS.length)
    for (const question of FLAGS) {
      expect(question.label.length, question.id).toBeGreaterThan(0)
      expect(question.wiki.length, question.id).toBeGreaterThan(0)
      if (question.answer.type === AnswerType.AREA)
        expect(OUTLINES.has(question.answer.outline), question.id).toBe(true)
      else expect(question.answer.tolerance, question.id).toBeGreaterThanOrEqual(15)
    }
  })

  it("paint big and spread-out countries whole, disputed ones and those across 180° too, and ask compact and speck ones as a point", () => {
    for (const code of ["de", "br", "ca", "au", "ie", "lb", "bs", "vu", "in", "cn", "ua", "cy", "cv", "tt", "ru", "fj"])
      expect(flag(code).answer.type, code).toBe(AnswerType.AREA)
    for (const code of ["va", "mc", "sg", "lu", "mt", "mv", "fm", "ki"])
      expect(flag(code).answer.type, code).toBe(AnswerType.POINT)
  })

  it("paint all of the United States, Alaska and Hawaii too", () => {
    const us = flag("us")
    if (us.answer.type !== AnswerType.AREA) throw new Error("the United States is asked as a point")
    const outline = OUTLINES.get(us.answer.outline)!
    const anchorage = { lat: 61.22, lon: -149.9 }
    const attu = { lat: 52.9, lon: 173.1 }
    const honolulu = { lat: 21.4, lon: -157.9 }
    for (const place of [anchorage, attu, honolulu])
      expect(outline.some((polygon) => insidePolygon(polygon, place))).toBe(true)
  })

  it("are the country rounds' countries, each with the same answer", () => {
    const answers = (type: QuestionType): Map<string, Answer> =>
      new Map(
        CATALOGUE.filter((question) => question.type === type).map((question) => [question.place, question.answer])
      )
    expect(answers(QuestionType.FLAG)).toEqual(answers(QuestionType.COUNTRY))
  })

  it("ask with the flag in place of the name", () => {
    expect(promptOf(flag("de"))).toBe(FLAG_AREA_PROMPT)
    expect(promptOf(flag("mc"))).toBe(FLAG_POINT_PROMPT)
    expect(flag("mc").label).toBe("Monaco")
    expect(flag("mc").answer.tolerance).toBe(60)
  })

  it("score a tight paint on a point country's answer highly, and a far one low", () => {
    for (const code of ["lu", "sg", "va", "ki"]) {
      const { answer } = flag(code)
      if (answer.type !== AnswerType.POINT) throw new Error(`${code} is painted whole`)
      const { at, tolerance } = answer
      const lat: number = at.lat
      const resolution = resolutionForTolerance(tolerance)
      const blob = (lat: number, lon: number): Distribution =>
        buildDistribution(
          gridDisk(latLngToCell(lat, lon, resolution), 2).map((cell) => {
            const [cellLat, cellLon] = cellToLatLng(cell)
            return { lat: cellLat, lon: cellLon, intensity: 1, area: cellArea(cell), h3: cell }
          }),
          0.05
        )
      expect(scoreDistribution(blob(lat, at.lon), at, tolerance).score, code).toBeGreaterThan(900)
      expect(scoreDistribution(blob(-lat, at.lon + 180), at, tolerance).score, code).toBeLessThan(320)
    }
  })
})
